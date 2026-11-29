import { shouldGate } from '../game/touch';
import { goFullscreenLandscape } from './fullscreen';

// Touch mode is landscape only: held upright, a full-screen card asks for the device to be turned sideways.

/** The card's words: the ask, and a smaller line for a device whose rotation lock keeps it upright. */
export const ROTATE_TEXT = 'Turn your device sideways to play';
export const ROTATE_NOTE = 'If it does not turn, switch off rotation lock.';

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/**
 * "Turn your device sideways to play", over everything (menus too) while shouldGate says so: touch mode held upright.
 * It is checked on every resize and orientation change. `onChange` hears it go up or down; the session tells the run,
 * which lets go of the player (and so pauses) while it is up.
 *
 * A tap on the card asks for full screen and the landscape lock, where the browser allows: on Android that turns the
 * game sideways even with auto-rotate off, and the resize that follows takes the card down. The tap goes no further,
 * so it never starts or resumes a run, nor reaches anything under the card.
 */
export class RotateGate {
  private readonly root: HTMLElement;
  private readonly doc: Document;
  private readonly win: Window;

  constructor(uiRoot: HTMLElement, private readonly touch: () => boolean, private readonly onChange: (up: boolean) => void) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.win = doc.defaultView!;
    this.root = div(doc, 'rotate-gate');
    this.root.hidden = true;
    const words = div(doc, 'rotate-words');
    words.append(div(doc, 'rotate-text', ROTATE_TEXT), div(doc, 'rotate-note', ROTATE_NOTE));
    // One card in the middle of the gate: the turning phone over the words.
    const card = this.root.appendChild(div(doc, 'rotate-card'));
    card.append(div(doc, 'rotate-phone'), words);
    this.root.addEventListener('click', this.onTap);
    uiRoot.append(this.root);
    this.win.addEventListener('resize', this.check);
    this.win.addEventListener('orientationchange', this.check);
    this.check();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Puts the card up or down to match the device. Call it too when touch mode comes on or goes off. */
  readonly check = (): void => {
    const up = shouldGate({ touch: this.touch(), portrait: this.win.innerHeight > this.win.innerWidth });
    if (up === this.isOpen) return;
    this.root.hidden = !up;
    this.onChange(up);
  };

  /** In the tap's gesture, as full screen needs it. */
  private readonly onTap = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    void goFullscreenLandscape(this.doc);
  };
}
