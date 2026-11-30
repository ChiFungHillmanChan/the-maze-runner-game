import type { KeypadOpener } from './storyHost';

// The box's keypad as the story opens it (stage 7). The pad takes the keyboard, so every key held is let go of and the
// mouse freed as it opens, and again as it closes, as Game's name prompt does around the name entry. The pad itself
// (ui/boxKeypad) and the run's input come in from Game, so this knows neither.

/** The pad, as this needs it (ui/boxKeypad's BoxKeypad). */
export interface KeypadPad {
  readonly isOpen: boolean;
  open(onDone: (code: string | null) => void): void;
  dispose(): void;
}

export interface KeypadHost {
  /** Let go of every key and touch, and free the pointer (as Game.namePrompt does as the name entry opens). */
  release(): void;
  /** Let go of every key and touch again, and take the pointer back (as it does as the entry closes). */
  relock(): void;
}

/** The keypad as the story opens it (storyHost KeypadOpener): the pad built on first use, the input freed around it. */
export class KeypadPrompt implements KeypadOpener {
  private pad: KeypadPad | null = null;

  constructor(private readonly make: () => KeypadPad, private readonly host: KeypadHost) {}

  /** False before the pad is built. */
  get isOpen(): boolean {
    return this.pad?.isOpen ?? false;
  }

  /** The input is freed, then the pad opens; as it closes the input is taken back, then `onDone` hears the code. */
  open(onDone: (code: string | null) => void): void {
    const pad = (this.pad ??= this.make());
    this.host.release();
    pad.open((code) => {
      this.host.relock();
      onDone(code);
    });
  }

  /** The pad's, once built. */
  dispose(): void {
    this.pad?.dispose();
    this.pad = null;
  }
}
