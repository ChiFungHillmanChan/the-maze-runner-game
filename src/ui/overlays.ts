import { CONFIG } from '../config';
import { glyphCanvas } from './glyphs';

// The page overlay, the sleep fade and a stub end screen (Task 14's menus replace it).

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A collected page, read in full: its glyph, its place in the code and its hint. */
export class PageOverlay {
  isOpen = false;
  private root: HTMLElement | null = null;

  constructor(private readonly uiRoot: HTMLElement) {}

  open(page: number, glyph: number, hint: string): void {
    const doc = this.uiRoot.ownerDocument;
    const root = (this.root ??= this.uiRoot.appendChild(div(doc, 'page-overlay')));
    const sheet = div(doc, 'page-sheet');
    const mark = div(doc, 'page-glyph');
    mark.append(glyphCanvas(glyph, 192)!);
    sheet.append(
      div(doc, 'page-title', `Page ${page}`),
      mark,
      div(doc, 'page-code', `Glyph ${page} of ${CONFIG.PAGES} for the way out`),
      div(doc, 'page-hint', hint),
      div(doc, 'page-close', 'E or move to put it away'),
    );
    root.replaceChildren(sheet);
    root.hidden = false;
    this.isOpen = true;
  }

  close(): void {
    if (this.root) this.root.hidden = true;
    this.isOpen = false;
  }
}

/** A full-screen black veil; 0 is clear, 1 is black. */
export class Fade {
  private readonly el: HTMLElement;
  private level = -1;

  constructor(uiRoot: HTMLElement) {
    this.el = uiRoot.appendChild(div(uiRoot.ownerDocument, 'fade'));
    this.set(0);
  }

  set(level: number): void {
    const v = Math.min(1, Math.max(0, level));
    if (v === this.level) return;
    this.level = v;
    this.el.style.opacity = String(v);
    this.el.hidden = v === 0;
  }
}

/** Stub end screen until Task 14: a title and nothing else. */
export function showEndStub(uiRoot: HTMLElement, title: string): HTMLElement {
  const doc = uiRoot.ownerDocument;
  const root = div(doc, 'end-stub');
  root.append(div(doc, 'end-title', title));
  return uiRoot.appendChild(root);
}
