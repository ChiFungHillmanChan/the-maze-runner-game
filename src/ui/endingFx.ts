import { NO_SCREENS, type FxScreens } from '../story/endingFx';
import { cutBar } from './cutBar';

// The endings' special screens (beta spec §17.10; beta stage 11): Not Responding's black screen, Sunset's photo-mode
// camera, Swap's monitor, a slip of board text, Recycle Bin's ceiling bar, MAZE!!'s credits and White's void. The scene
// decides what is up (story/endingFx fxScreens); this only draws an FxScreens, writing the DOM only when a value changes,
// so a frame that changes nothing touches nothing and allocates nothing. Each screen is its own child, shown by `hidden`;
// the whole sits under the scene's overlay (its bars, card and fade cover it) and takes no pointer.

const SVG = 'http://www.w3.org/2000/svg';

/** The camera's strokes, on a 24-unit square: the body with its hump, the lens, and the flash's dot. */
const CAMERA_PATH = 'M3 8h3.8l1.7-2.6h7l1.7 2.6H21v11H3z M15.6 13.4a3.6 3.6 0 1 1-7.2 0a3.6 3.6 0 1 1 7.2 0z M18.2 10.6h.01';

const div = (doc: Document, className: string, hidden = false): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, hidden });

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Whether two lists of lines read the same (null is no list). */
function sameLines(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === b) return true;
  if (a === null || b === null || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class EndingFxView {
  readonly el: HTMLElement;
  private readonly doc: Document;
  private readonly crashEl: HTMLElement;
  private readonly crashText: HTMLElement;
  private readonly cameraEl: HTMLElement;
  private readonly monitorEl: HTMLElement;
  private readonly slipEl: HTMLElement;
  private readonly barEl: HTMLElement;
  private readonly barLabel: HTMLElement;
  private readonly barFill: HTMLElement;
  private readonly creditsEl: HTMLElement;
  private creditLines: HTMLElement[] = [];
  private readonly whiteEl: HTMLElement;
  /** What is on the page now: the screens as last drawn (the bar's fill in tenths of a percent, the white in thousandths). */
  private readonly shown = {
    up: false,
    crash: null as string | null,
    camera: false,
    monitor: false,
    slip: null as readonly string[] | null,
    bar: null as string | null,
    barPct: -1,
    credits: null as readonly string[] | null,
    creditsShown: -1,
    white: 0,
  };

  constructor(uiRoot: HTMLElement) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.el = div(doc, 'endfx', true);

    // Swap's monitor: a bezel round the picture, the glass's lines and shade over it.
    this.monitorEl = div(doc, 'endfx-monitor', true);
    this.monitorEl.append(div(doc, 'endfx-monitor-glass'), div(doc, 'endfx-monitor-led'));

    // Sunset's photo-mode camera, at the top right.
    this.cameraEl = div(doc, 'endfx-camera', true);
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'endfx-camera-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', CAMERA_PATH);
    svg.append(path);
    this.cameraEl.append(svg);

    // Recycle Bin's bar on the tunnel's ceiling: the shared `_cut/` bar (ui/cutBar), its label over a thin track.
    const bar = cutBar(doc, 'endfx-bar');
    this.barEl = bar.root;
    this.barEl.hidden = true;
    this.barLabel = bar.label;
    this.barFill = bar.fill;

    // A slip of board text, its lines as written.
    this.slipEl = div(doc, 'endfx-slip dev-slip', true); // the run's patch slip's paper (17-voice.css .dev-slip)

    // Not Responding: black, and the system's message in the middle.
    this.crashEl = div(doc, 'endfx-crash', true);
    this.crashText = div(doc, 'endfx-crash-text');
    this.crashEl.append(this.crashText);

    // MAZE!!'s credits, on black.
    this.creditsEl = div(doc, 'endfx-credits', true);

    // White's void, over everything else.
    this.whiteEl = div(doc, 'endfx-white', true);

    this.el.append(this.monitorEl, this.cameraEl, this.barEl, this.slipEl, this.crashEl, this.creditsEl, this.whiteEl);
    uiRoot.append(this.el);
  }

  /** Draws `s`: each screen up, changed or put away as it says. */
  show(s: FxScreens): void {
    const c = this.shown;

    if (s.crash !== c.crash) {
      if (s.crash !== null) this.crashText.textContent = s.crash;
      if ((s.crash === null) !== (c.crash === null)) this.crashEl.hidden = s.crash === null;
      c.crash = s.crash;
    }

    if (s.camera !== c.camera) this.cameraEl.hidden = !(c.camera = s.camera);
    if (s.monitor !== c.monitor) this.monitorEl.hidden = !(c.monitor = s.monitor);

    if (!sameLines(s.slip, c.slip)) {
      if (s.slip !== null) this.slipEl.textContent = s.slip.join('\n');
      if ((s.slip === null) !== (c.slip === null)) this.slipEl.hidden = s.slip === null;
      c.slip = s.slip;
    }

    const label = s.bar === null ? null : s.bar.label;
    if (label !== c.bar) {
      if (label !== null) this.barLabel.textContent = label;
      if ((label === null) !== (c.bar === null)) this.barEl.hidden = label === null;
      c.bar = label;
    }
    if (s.bar !== null) {
      const pct = Math.round(clamp01(s.bar.value) * 1000) / 10;
      if (pct !== c.barPct) this.barFill.style.width = `${(c.barPct = pct)}%`;
    }

    const lines = s.credits === null ? null : s.credits.lines;
    if (!sameLines(lines, c.credits)) {
      if (lines !== null) {
        this.creditLines = lines.map((t) => Object.assign(this.doc.createElement('div'), { className: 'endfx-credit', textContent: t }));
        this.creditsEl.replaceChildren(...this.creditLines);
        c.creditsShown = -1;
      }
      if ((lines === null) !== (c.credits === null)) this.creditsEl.hidden = lines === null;
      c.credits = lines;
    }
    if (s.credits !== null) {
      const n = Math.min(this.creditLines.length, Math.max(0, Math.floor(s.credits.shown)));
      if (n !== c.creditsShown) {
        // The lines not up yet keep their room (visibility), so a line coming up moves none of the others.
        for (let i = 0; i < this.creditLines.length; i++) this.creditLines[i]!.classList.toggle('shown', i < n);
        c.creditsShown = n;
      }
    }

    const white = Math.round(clamp01(s.white) * 1000) / 1000;
    if (white !== c.white) {
      if (white > 0) this.whiteEl.style.opacity = String(white);
      if ((white > 0) !== (c.white > 0)) this.whiteEl.hidden = white <= 0;
      c.white = white;
    }

    const up = c.crash !== null || c.camera || c.monitor || c.slip !== null || c.bar !== null || c.credits !== null || c.white > 0;
    if (up !== c.up) this.el.hidden = !(c.up = up);
  }

  /** Puts every screen away. */
  hide(): void {
    this.show(NO_SCREENS);
  }

  dispose(): void {
    this.el.remove();
  }
}
