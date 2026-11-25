import { shouldGate } from '../game/touch';

// Touch mode is landscape only: held upright, a full-screen card asks for the device to be turned sideways.

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/**
 * "Turn your device sideways to play", over everything (menus too) while shouldGate says so: touch mode held upright.
 * It is checked on every resize and orientation change. `onChange` hears it go up or down; the session tells the run,
 * which lets go of the player (and so pauses) while it is up.
 */
export class RotateGate {
  private readonly root: HTMLElement;
  private readonly win: Window;

  constructor(uiRoot: HTMLElement, private readonly touch: () => boolean, private readonly onChange: (up: boolean) => void) {
    const doc = uiRoot.ownerDocument;
    this.win = doc.defaultView!;
    this.root = div(doc, 'rotate-gate');
    this.root.hidden = true;
    this.root.append(div(doc, 'rotate-phone'), div(doc, 'rotate-text', 'Turn your device sideways to play'));
    uiRoot.append(this.root);
    this.win.addEventListener('resize', this.check);
    this.win.addEventListener('orientationchange', this.check);
    this.check();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Puts the card up or down to match the device. Call it too when touch mode comes on. */
  readonly check = (): void => {
    const up = shouldGate({ touch: this.touch(), portrait: this.win.innerHeight > this.win.innerWidth });
    if (up === this.isOpen) return;
    this.root.hidden = !up;
    this.onChange(up);
  };
}
