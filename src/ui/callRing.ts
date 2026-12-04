import { ringAngle } from '../story/calling';

// The call ring (beta spec §17.8): hold Call (Q; on touch the mouth button) near a Husk and the names you have learned
// stand round the middle of the screen, the oldest at the top, the Husk's grey plate above them. The look's travel picks
// one (the finger's, on touch), release calls it. Below it, the prompt while a Husk is near enough to hear. A DOM layer:
// the Husk system (game/huskSystem) shows it, reads the mouth button and the finger, and hides it with the HUD.

/** What the ring shows while it is open. */
export interface RingView {
  /** The names, oldest first, as the ring writes them. */
  names: readonly string[];
  /** The one picked now, or null. */
  pick: number | null;
  /** The Husk's plate, above the ring. */
  plate: string;
}

export class CallRing {
  readonly root: HTMLElement;
  /** The mouth button (touch): held to open the ring, the finger's travel from its middle picks, lifted calls. */
  readonly mouth: HTMLButtonElement;
  /** The mouth button's finger is down. */
  touchHeld = false;
  /** The finger's travel from where it came down (px, right and down). */
  readonly finger = { x: 0, y: 0 };
  private readonly ring: HTMLElement;
  private readonly plate: HTMLElement;
  private readonly hintEl: HTMLElement;
  private names: HTMLElement[] = [];
  private shownNames = '';
  private picked: number | null = null;
  private start = { x: 0, y: 0 };

  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.root = parent.appendChild(Object.assign(doc.createElement('div'), { className: 'call-ring' }));
    this.ring = this.root.appendChild(Object.assign(doc.createElement('div'), { className: 'call-ring-names' }));
    this.ring.setAttribute('role', 'listbox');
    this.ring.hidden = true;
    this.plate = this.ring.appendChild(Object.assign(doc.createElement('div'), { className: 'call-ring-plate' }));
    this.hintEl = this.root.appendChild(Object.assign(doc.createElement('div'), { className: 'call-ring-hint' }));
    this.hintEl.hidden = true;
    this.mouth = this.root.appendChild(Object.assign(doc.createElement('button'), { className: 'touch-button call-ring-mouth', type: 'button' }));
    this.mouth.setAttribute('aria-label', 'Call a name');
    this.mouth.hidden = true;
    const lips = this.mouth.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    lips.setAttribute('viewBox', '0 0 24 24');
    lips.setAttribute('aria-hidden', 'true');
    lips.innerHTML = '<path d="M3 12c3-4 6-5 9-3 3-2 6-1 9 3-3 4-6 5-9 5s-6-1-9-5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 12h14" stroke="currentColor" stroke-width="1.4"/>';
    this.mouth.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        this.mouth.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic or already-gone pointer: the press still counts
      }
      this.touchHeld = true;
      this.start = { x: e.clientX, y: e.clientY };
      this.finger.x = this.finger.y = 0;
      this.mouth.classList.add('down');
    });
    this.mouth.addEventListener('pointermove', (e) => {
      if (!this.touchHeld) return;
      this.finger.x = e.clientX - this.start.x;
      this.finger.y = e.clientY - this.start.y;
    });
    const lift = (): void => {
      this.touchHeld = false;
      this.mouth.classList.remove('down');
    };
    this.mouth.addEventListener('pointerup', lift);
    this.mouth.addEventListener('pointercancel', lift);
  }

  /** The ring open on `view`, or (null) closed. */
  show(view: RingView | null): void {
    this.ring.hidden = view === null;
    if (!view) return;
    const key = view.names.join('\n');
    if (key !== this.shownNames) {
      this.shownNames = key;
      for (const el of this.names) el.remove();
      const doc = this.root.ownerDocument;
      this.names = view.names.map((n, i) => {
        const el = this.ring.appendChild(Object.assign(doc.createElement('div'), { className: 'call-ring-name', textContent: n }));
        el.setAttribute('role', 'option');
        el.style.setProperty('--a', `${((ringAngle(i, view.names.length) * 180) / Math.PI).toFixed(2)}deg`);
        return el;
      });
      this.picked = null;
    }
    if (this.plate.textContent !== view.plate) this.plate.textContent = view.plate;
    if (this.picked !== view.pick) {
      if (this.picked !== null) this.names[this.picked]?.classList.remove('picked');
      if (view.pick !== null) this.names[view.pick]?.classList.add('picked');
      this.picked = view.pick;
    }
  }

  /** The line under the middle: the prompt, or that no name is known yet; null for none. */
  hint(text: string | null): void {
    this.hintEl.hidden = text === null;
    if (text !== null && this.hintEl.textContent !== text) this.hintEl.textContent = text;
  }

  /** The mouth button on show (touch mode, a Husk near enough to hear, or the ring open). */
  showMouth(shown: boolean): void {
    if (this.mouth.hidden === shown) this.mouth.hidden = !shown;
    if (!shown && this.touchHeld) {
      this.touchHeld = false;
      this.mouth.classList.remove('down');
    }
  }

  get isOpen(): boolean {
    return !this.ring.hidden;
  }
}
