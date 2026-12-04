import { LOOP_UI } from '../story/script/s18loop';

// The veil over the world while you sleep by day (beta 15d, game/daySleep): the night's dark laid over play, the HUD
// (the clock running fast) above it, and one line in the people's serif saying how to get up (S18 sleep.veil). A tap or
// a click on it gets you up (touch has no key to press).

export class DaySleepVeil {
  private readonly el: HTMLElement;
  /** A tap or a click on the veil: get up. */
  onTap: (() => void) | null = null;

  constructor(root: HTMLElement) {
    const doc = root.ownerDocument;
    this.el = root.appendChild(doc.createElement('div'));
    this.el.className = 'day-sleep';
    this.el.hidden = true;
    const line = this.el.appendChild(doc.createElement('p'));
    line.className = 'day-sleep-line';
    line.textContent = LOOP_UI.veil;
    this.el.addEventListener('pointerdown', (e: Event) => {
      e.preventDefault();
      this.onTap?.();
    });
  }

  get shown(): boolean {
    return !this.el.hidden;
  }

  show(on: boolean): void {
    this.el.hidden = !on;
  }

  dispose(): void {
    this.el.remove();
  }
}
