import type { InputFrame } from './input';

// Day 1's start (beta spec §2, §12 No Response; beta stage 01): "the test has not started" until the player's first input,
// so day 1's clock stands still until then. Real seconds of play with no input count up, and at NO_RESPONSE_AFTER they
// reach No Response (`idle`, whose after is Back to day 1). Any input starts the test, and the count is then done with.
// A run woken on a later day has started. Paused frames, the black and scenes never reach it (Game steps it only in play).

/** Real seconds of play with no input on day 1 before No Response (two minutes). */
export const NO_RESPONSE_AFTER = 120;

/** What a step of day 1's start says: the clock stands (`wait`), runs (`run`), or No Response is reached (`idle`, once). */
export type TestStep = 'wait' | 'run' | 'idle';

/** Whether a frame's input is any input of the player's: a move, a look, a press or a hold. */
export function touched(i: InputFrame): boolean {
  return i.forward !== 0 || i.strafe !== 0 || i.lookDX !== 0 || i.lookDY !== 0 || i.sprint || i.crouch || i.interact || i.useHeld
    || i.lantern || i.hints === true || i.journal || i.pen || i.fire === true || i.orbitHeld === true || i.jump === true;
}

export class TestStart {
  /** Real seconds of play since the waking with no input. */
  private still = 0;
  /** The seconds day 1 waited before the input that started it (beta stage 03: the dev's open.moved), or null. */
  private waitedFor: number | null = null;

  /** `started` true: nothing waits (a test's rig, or a run that never waits). */
  constructor(private started = false) {}

  /** Whether the test has started: the first input came, No Response was reached, or the run woke past day 1. */
  get begun(): boolean {
    return this.started;
  }

  /** Day 1's wait before the input that started the test, in real seconds of play; null until an input on day 1 has. */
  get waited(): number | null {
    return this.waitedFor;
  }

  /** Seconds of play still before No Response, while it waits. */
  get left(): number {
    return Math.max(0, NO_RESPONSE_AFTER - this.still);
  }

  /** One step of play on `day`, `dt` real seconds long, `input` whether it held any input (touched). */
  step(day: number, dt: number, input: boolean): TestStep {
    if (this.started || day !== 1 || input) {
      if (!this.started && day === 1) this.waitedFor = this.still;
      this.started = true;
      return 'run';
    }
    this.still += dt;
    if (this.still < NO_RESPONSE_AFTER) return 'wait';
    this.started = true; // once: the ending goes on under its own black
    return 'idle';
  }
}
