import type { HudClockView } from '../story/hudClock';

// The clock chip's thin bar (beta spec §17.2): the day from 06:00 to 06:00 filling up to now, the three builds as ticks
// on its night part (03:00's pink, night 7's 21:00 labelled `release`); during a build it runs the build's 10 s. Drawn
// from story/hudClock's view; it writes only what changed.

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

export class HudClockBar {
  readonly root: HTMLElement;
  private readonly fillEl: HTMLElement;
  private readonly ticks: HTMLElement[] = [];
  private shown = { fill: '', building: false, ticks: '' };

  constructor(doc: Document) {
    this.root = div(doc, 'hud-build-bar');
    this.root.hidden = true;
    this.fillEl = this.root.appendChild(div(doc, 'hud-build-fill'));
  }

  /** Shows `view`'s bar, or hides it (a HUD with no dev clock). */
  update(view: HudClockView | null): void {
    if (view === null) {
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    const doc = this.root.ownerDocument;
    const key = view.ticks.map((t) => `${t.at.toFixed(4)}${t.pink ? 'p' : ''}${t.label ?? ''}`).join(',');
    if (key !== this.shown.ticks) {
      this.shown.ticks = key;
      view.ticks.forEach((t, i) => {
        const el = this.ticks[i] ?? this.root.appendChild((this.ticks[i] = div(doc, 'hud-build-tick')));
        el.className = `hud-build-tick${t.pink ? ' pink' : ''}${t.label ? ' labelled' : ''}`;
        el.style.left = `${(t.at * 100).toFixed(2)}%`;
        el.textContent = t.label ?? '';
      });
    }
    if (view.building !== this.shown.building) this.root.classList.toggle('building', (this.shown.building = view.building));
    const fill = view.fill.toFixed(3);
    if (fill !== this.shown.fill) this.fillEl.style.transform = `scaleX(${(this.shown.fill = fill)})`;
  }
}
