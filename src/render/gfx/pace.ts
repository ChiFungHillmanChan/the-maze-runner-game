// The frame-rate limit, paced evenly (R22p): replaces R20e's phase-keeping, whose 60 on a 144 Hz display drew a 1-2-1-2
// pattern of frames, a judder worse than the frame rate it saved. Pure: no DOM, so it runs in Node, and nothing here
// allocates once built, as the loop calls due() every frame.
//
// The display's frame period is learnt from the rAF timestamps due() is shown: a low percentile of the recent intervals,
// so a slow frame does not count as the display's. A limit then lets through every n-th frame, n the most frames a draw
// may take while still drawing at or above the limit, so every gap between two draws is the same: the lowest even rate
// at or above the limit. 60 Hz under 60 draws 60, 59.94 Hz every frame, 75, 90 and 100 Hz every frame, 120 Hz 60,
// 144 Hz 72, 165 Hz 82.5, 240 Hz 60; 30 on 60 Hz draws 30. Frames slower than the display all draw.

/** How many recent intervals the period is learnt from. */
const WINDOW = 60;
/** The period is learnt afresh every this many intervals, and not before this many have been seen. */
const EVERY = 30;
/** The percentile of the intervals taken as the display's period: low, so slow frames do not count. */
const PERCENTILE = 0.1;
/** An interval longer than this (ms) is no frame of the display: a pause, the held view's redraw, a hidden tab. */
const MAX_INTERVAL_MS = 50;
/** The period until it is learnt: a 60 Hz display's. */
const DEFAULT_PERIOD_MS = 1000 / 60;
/** How far over a whole frame count the display's rate may be and still take that count (59.94 Hz under 60: one). */
const ROUNDING = 0.05;

export class FramePace {
  /** The last WINDOW intervals, as a ring: `head` is where the next goes. */
  private readonly ring = new Float64Array(WINDOW);
  /** A scratch copy of the ring to sort, reused. */
  private readonly sorted = new Float64Array(WINDOW);
  private head = 0;
  /** Intervals recorded, all told (only whether it has reached WINDOW and EVERY matters). */
  private recorded = 0;
  /** Intervals recorded since the period was last learnt. */
  private sinceLearnt = 0;
  /** The timestamp due() was last shown; -Infinity before the first. */
  private prev = -Infinity;
  /** When the last frame let through was drawn; -Infinity before the first, and after restart(). */
  private lastDrawn = -Infinity;
  /** The display's frame period (ms), as learnt. */
  private p = DEFAULT_PERIOD_MS;

  /** The display's frame period (ms), as learnt so far. */
  get period(): number {
    return this.p;
  }

  /**
   * Whether the frame at `now` (a rAF timestamp, ms) is due under `limit` fps (0: none, every frame draws). Every call
   * is one frame the display showed, drawn or not, and teaches the period. A frame skipped is not made up: the gap is
   * counted from the last frame drawn.
   */
  due(now: number, limit: number): boolean {
    this.observe(now);
    if (limit <= 0) {
      this.lastDrawn = now;
      return true;
    }
    const p = this.p;
    const n = Math.max(1, Math.floor(1000 / p / limit + ROUNDING));
    // n = 1: the display is no faster than the limit, so every frame it shows draws. No gap is tested, as a period
    // learnt over a slow spell (twice the display's) would refuse every frame that comes early by a hair.
    if (n > 1 && now - this.lastDrawn < n * p - p / 2) return false;
    this.lastDrawn = now;
    return true;
  }

  /** The limit changed: the next frame draws. What was learnt of the display stays. */
  restart(): void {
    this.lastDrawn = -Infinity;
  }

  private observe(now: number): void {
    const dt = now - this.prev;
    this.prev = now;
    if (!(dt > 0 && dt <= MAX_INTERVAL_MS)) return;
    this.ring[this.head] = dt;
    this.head = (this.head + 1) % WINDOW;
    if (this.recorded < WINDOW) this.recorded++;
    if (++this.sinceLearnt < EVERY) return;
    this.sinceLearnt = 0;
    this.learn();
  }

  /** The period from the intervals held: their PERCENTILE, sorted in the scratch copy, with no allocation. */
  private learn(): void {
    const m = this.recorded; // until the ring is full, its first m places are the ones filled
    this.sorted.set(this.ring);
    for (let i = m; i < WINDOW; i++) this.sorted[i] = Infinity; // places not yet filled sort last
    this.sorted.sort();
    this.p = this.sorted[Math.floor(PERCENTILE * (m - 1))];
  }
}
