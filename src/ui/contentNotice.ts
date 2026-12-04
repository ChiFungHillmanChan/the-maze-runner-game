import { Layer, button, el } from './menus';

// The content notice (spec 10.6): before the title, once per browser (core/notice), and again from the title's foot.
// It is the only place that names what ending 6 implies, which the game itself never shows.

export const CONTENT_NOTICE = {
  title: 'Before you play',
  lines: [
    'This game contains violence, including people being shot.',
    'It also deals with suicide. This is never shown on screen.',
    'If these subjects are hard for you right now, take care of yourself. Talking to someone you trust, or to a local helpline, can help.',
  ],
  continue: 'Continue',
} as const;

/** The notice over everything (z as the endings book's): the title, the lines, and Continue. */
export class ContentNotice extends Layer {
  private readonly go: HTMLButtonElement;
  private onDone: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-notice');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box notice-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', CONTENT_NOTICE.title);
    this.go = button(doc, CONTENT_NOTICE.continue, () => this.done(), 'menu-button menu-primary');
    box.append(
      el(doc, 'h2', 'menu-heading notice-title', CONTENT_NOTICE.title),
      ...CONTENT_NOTICE.lines.map((text) => el(doc, 'p', 'notice-line', text)),
      this.go,
    );
    this.root.append(box);
  }

  /**
   * Shows it, with Continue focused; Continue hides it, then calls `onDone` once. Only Continue: this is the showing
   * before the first title, which is to be acknowledged, so Escape does nothing here.
   */
  show(onDone: () => void): void {
    this.open(onDone, false);
  }

  /** The notice again, from the title's foot: it has been acknowledged once, so Escape closes it as Continue does. */
  again(): void {
    this.open(() => {}, true);
  }

  private open(onDone: () => void, escape: boolean): void {
    this.onDone = onDone;
    this.onEscape = escape ? () => this.done() : null;
    this.reveal();
    this.go.focus();
  }

  /** Hidden, and `onDone` let go of before it runs, so a second press calls nothing. */
  private done(): void {
    const next = this.onDone;
    this.onDone = null;
    this.hide();
    next?.();
  }
}
