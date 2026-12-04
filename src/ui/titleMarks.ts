import { testLabel } from '../story/book';
import { BOOK_UI } from '../story/script/s18book';
import type { TitleLook } from '../story/titleLook';

// The title's marks after an ending (beta spec §17.14; beta stage 13, story/titleLook): the "v1.0" sticker and the
// folder on the logo, "reinstalled" under it in small mono, grass beyond in the backdrop (the reel's), and the test's
// number at the bottom right (`Test #004`). The title places them (TitleScreen); `set` shows the ones the look asks for.

/** The folder on the logo (Shelved): a plain folder, drawn in the logo's colour. */
const FOLDER_SVG = '<svg viewBox="0 0 24 20" aria-hidden="true"><path d="M1 3a2 2 0 0 1 2-2h6l2 3h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z"/></svg>';

/** Grass beyond (Everyone): a low rise of grass along the backdrop's foot under a pale light. */
const GRASS_SVG = '<svg viewBox="0 0 800 160" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
  '<defs><linearGradient id="title-grass-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9ed37a"/><stop offset="1" stop-color="#2f5a2a"/></linearGradient></defs>' +
  '<path fill="url(#title-grass-g)" d="M0 160V96C120 70 240 64 400 74S660 96 800 80V160z"/>' +
  `<g fill="#6fae55">${Array.from({ length: 40 }, (_, i) => {
    const x = i * 20 + ((i * 7) % 11), h = 14 + ((i * 13) % 17);
    return `<path d="M${x} 160L${x + 3} ${100 - h + ((i * 5) % 9)}L${x + 6} 160z"/>`;
  }).join('')}</g></svg>`;

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  return Object.assign(doc.createElement(tag), { className, textContent: text });
}

export class TitleMarks {
  readonly sticker: HTMLElement;
  readonly folder: HTMLElement;
  readonly reinstalled: HTMLElement;
  readonly test: HTMLElement;
  readonly grass: HTMLElement;

  constructor(doc: Document) {
    this.sticker = el(doc, 'span', 'title-sticker', BOOK_UI.v1);
    this.folder = el(doc, 'span', 'title-folder');
    this.folder.innerHTML = FOLDER_SVG;
    this.reinstalled = el(doc, 'p', 'title-reinstalled', BOOK_UI.reinstalled);
    this.test = el(doc, 'p', 'title-test');
    this.grass = el(doc, 'div', 'title-grass');
    this.grass.innerHTML = GRASS_SVG;
    this.set(null, 0);
  }

  /** Shows the marks `look` asks for, and test `n`'s number (none before the first test). */
  set(look: TitleLook | null, n: number): void {
    this.sticker.hidden = look !== 'v1';
    this.folder.hidden = look !== 'folder';
    this.reinstalled.hidden = look !== 'reinstalled';
    this.grass.hidden = look !== 'grass';
    this.test.textContent = n > 0 ? BOOK_UI.test.replace('{n}', testLabel(n)) : '';
    this.test.hidden = n <= 0;
  }
}
