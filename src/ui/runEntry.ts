import { Layer, el } from './menus';

// A run the player starts from a menu (New Game, Continue, the Graphics card's Play, the end screen's New Game). Its
// build holds the page for a second or more on a cold start, as every program is built before play (jank-yard), so the
// menu says so first: the click's own work (sound, full screen) is done in the click, the cover goes up, and the build
// waits until the cover has been painted. A death's reload keeps its blackout, and the bench and shots pages build at
// once: none of those comes through here. RunEntry is pure and tested in Node; the cover needs a Document.

/** Over the menu while a run's build holds the page. */
export const ENTERING_LINE = 'Entering the maze…';

/** What RunEntry puts up while a start waits and takes down after its build. */
export interface EntryCover {
  show(): void;
  hide(): void;
}

/** Runs `go` once what is on screen now has been painted. */
export type AfterPaint = (go: () => void) => void;

/** The browser's: the next frame (its paint follows the frame's callbacks), then a task after that paint. */
export const afterPaint =
  (win: Pick<Window, 'requestAnimationFrame' | 'setTimeout'>): AfterPaint =>
  (go) => {
    win.requestAnimationFrame(() => win.setTimeout(go, 0));
  };

/** One start at a time, from a click or tap: its gesture at once, its build once the cover is on screen. */
export class RunEntry {
  private waiting = false;

  constructor(
    private readonly cover: EntryCover,
    private readonly paint: AfterPaint,
  ) {}

  /** Whether a start is waiting for its cover to be painted. */
  get pending(): boolean {
    return this.waiting;
  }

  /**
   * A start: `gesture` now (the work that needs the click's user activation), then the cover, then `build` once the
   * cover is painted; the cover comes down after the build, built or thrown. A start asked for while one waits is
   * dropped, so a second click or Enter starts nothing.
   */
  enter(gesture: () => void, build: () => void): void {
    if (this.waiting) return;
    gesture();
    this.waiting = true;
    this.cover.show();
    this.paint(() => {
      try {
        build();
      } finally {
        this.waiting = false;
        this.cover.hide();
      }
    });
  }
}

/** ENTERING_LINE over every menu, under only the lost-context cover and the rotate card; it takes the clicks under it. */
export class EnteringCover extends Layer implements EntryCover {
  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-entering');
    this.root.setAttribute('role', 'status');
    this.root.append(el(this.doc, 'p', 'menu-entering-text', ENTERING_LINE));
  }

  show(): void {
    // The button or field that started the run lets go of the keyboard, so Space or Enter can't press it under the cover.
    const active = this.doc.activeElement;
    if (active instanceof HTMLElement) active.blur();
    this.reveal();
  }
}
