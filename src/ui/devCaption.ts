import type { Glyph } from '../story/devLines';
import { S18V } from '../story/script/s18v';

// The dev's caption (beta spec §17.1): a strip at top centre, `dev ▸` and the words as they are typed, with the fork and
// bowl at lunch or the editor at dusk; and the opening's line over the black (`Test #001 started.`), typed in the middle
// of the screen. game/devVoice types the words; this only shows them, writing the DOM only when they change. Neither
// takes the pointer, so a caption never blocks play.

const SVG = 'http://www.w3.org/2000/svg';

/** The glyphs' strokes, on a 16-unit square: a fork over a bowl; an editor's window with `</>` in it. */
const GLYPH_PATHS: Readonly<Record<'lunch' | 'editor', string>> = {
  lunch: 'M4.5 1.5v5 M3 1.5v3a1.5 1.5 0 0 0 3 0v-3 M1.5 9h13a6.5 5.5 0 0 1-13 0z',
  editor: 'M1.5 2.5h13v11h-13z M1.5 5h13 M6.2 7.5 4.2 9.5l2 2 M9.8 7.5l2 2-2 2',
};

const span = (doc: Document, className: string, text = ''): HTMLSpanElement =>
  Object.assign(doc.createElement('span'), { className, textContent: text });

export class DevCaption {
  readonly root: HTMLElement;
  readonly system: HTMLElement;
  private readonly glyphs: Record<'lunch' | 'editor', SVGSVGElement>;
  private readonly textEl: HTMLElement;
  private readonly systemText: HTMLElement;
  private shown = { text: null as string | null, glyph: null as Glyph, done: false, system: null as string | null, systemDone: false };

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.root = Object.assign(doc.createElement('div'), { className: 'dev-caption', hidden: true });
    const head = span(doc, 'dev-caption-head');
    this.glyphs = { lunch: this.glyph(doc, 'lunch'), editor: this.glyph(doc, 'editor') };
    head.append(this.glyphs.lunch, this.glyphs.editor, span(doc, 'dev-caption-prefix', `${S18V['dev.prefix']} `));
    this.textEl = span(doc, 'dev-caption-text');
    // Typed letter by letter, already in the language (game/devVoice): the page translator leaves it alone.
    this.textEl.setAttribute('translate', 'no');
    this.root.append(head, this.textEl, span(doc, 'dev-caret'));
    this.system = Object.assign(doc.createElement('div'), { className: 'dev-system', hidden: true });
    this.systemText = span(doc, 'dev-system-text');
    this.systemText.setAttribute('translate', 'no');
    this.system.append(this.systemText, span(doc, 'dev-caret'));
    uiRoot.append(this.root, this.system);
  }

  private glyph(doc: Document, kind: 'lunch' | 'editor'): SVGSVGElement {
    const svg = doc.createElementNS(SVG, 'svg') as SVGSVGElement;
    svg.setAttribute('class', `dev-caption-glyph dev-glyph-${kind}`);
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', GLYPH_PATHS[kind]);
    svg.append(path);
    svg.setAttribute('hidden', '');
    return svg;
  }

  /** The caption shows `text` (as typed so far) with `glyph`; `done` once the line is whole (its caret blinks). */
  show(text: string, glyph: Glyph, done: boolean): void {
    const s = this.shown;
    if (s.text === null) this.root.hidden = false;
    if (text !== s.text) this.textEl.textContent = s.text = text;
    if (glyph !== s.glyph || s.text === null) {
      for (const k of ['lunch', 'editor'] as const) {
        if (k === glyph) this.glyphs[k].removeAttribute('hidden');
        else this.glyphs[k].setAttribute('hidden', '');
      }
      s.glyph = glyph;
    }
    if (done !== s.done) this.root.classList.toggle('done', (s.done = done));
  }

  hide(): void {
    if (this.shown.text === null) return;
    this.root.hidden = true;
    this.shown.text = null;
  }

  /** The opening's line over the black, typed so far. */
  showSystem(text: string, done: boolean): void {
    const s = this.shown;
    if (s.system === null) this.system.hidden = false;
    if (text !== s.system) this.systemText.textContent = s.system = text;
    if (done !== s.systemDone) this.system.classList.toggle('done', (s.systemDone = done));
  }

  hideSystem(): void {
    if (this.shown.system === null) return;
    this.system.hidden = true;
    this.shown.system = null;
  }

  /** What the caption shows now: its text, or null while hidden. */
  get text(): string | null {
    return this.shown.text;
  }

  get systemLine(): string | null {
    return this.shown.system;
  }

  dispose(): void {
    this.root.remove();
    this.system.remove();
  }
}
