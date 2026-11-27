import { PRESET_LABEL } from '../render/gfx/copy';
import type { Preset } from '../render/gfx/settings';
import { Layer, button, el } from './menus';

// The first start's Graphics card (design §6.3), the cover while the graphics context is lost (§6.6), and the lines
// both say. The words are pure and tested in Node; the layers need a Document.

/** On the title while the test runs, and on the card if it opens meanwhile. */
export const TESTING_LINE = 'Testing your graphics…';
/** On the title when the chip draws in software (design §7.1). */
export const SOFTWARE_NOTICE =
  'Your browser is drawing the game without the graphics card, so it will run slowly. In Chrome: Settings → System → turn on "Use graphics acceleration when available", then restart Chrome.';
/** On the cover while the graphics context is lost. */
export const LOST_LINE = 'Graphics restarting…';

/** 'We tested this computer: Intel(R) UHD Graphics 620. We picked Medium.' */
export const cardText = (chip: string, p: Preset): string => `We tested this computer: ${chip}. We picked ${PRESET_LABEL[p]}.`;

/** What the card says: TESTING_LINE while the test runs, then the chip and the preset (R18h). */
export const cardLine = (testing: boolean, chip: string, p: Preset): string => (testing ? TESTING_LINE : cardText(chip, p));

/**
 * The one-time Graphics card before the first run: what the test picked, then Play or Change settings. It stands over
 * the title; Settings opens over it, so it is still up after Back.
 */
export class GraphicsCard extends Layer {
  private readonly text: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private play: () => void = () => {};
  private change: () => void = () => {};

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-card');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box');
    this.text = el(doc, 'p', 'menu-card-text');
    this.playButton = button(doc, 'Play', () => this.play(), 'menu-button menu-primary');
    const row = el(doc, 'div', 'menu-row');
    row.append(this.playButton, button(doc, 'Change settings', () => this.change()));
    box.append(el(doc, 'h2', 'menu-heading', 'Graphics'), this.text, row);
    this.root.append(box);
  }

  /** Up with `text`; Play does `play`, Change settings `change`. Play takes the focus, so Enter plays. */
  show(text: string, play: () => void, change: () => void): void {
    this.text.textContent = text;
    this.play = play;
    this.change = change;
    this.reveal();
    this.playButton.focus();
  }

  /** New words while it is up: the test finished. */
  setText(text: string): void {
    this.text.textContent = text;
  }
}

/** The cover while the graphics context is lost: LOST_LINE, and once the guard gives up, a Reload button. */
export class GraphicsOverlay extends Layer {
  private readonly reloadButton: HTMLButtonElement;
  private reload: () => void = () => {};

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-lost');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box');
    this.reloadButton = button(doc, 'Reload', () => this.reload(), 'menu-button menu-primary');
    box.append(el(doc, 'p', 'menu-lost-text', LOST_LINE), this.reloadButton);
    this.root.append(box);
    this.reloadButton.hidden = true;
  }

  lost(): void {
    this.reloadButton.hidden = true;
    this.reveal();
  }

  /** The context has not come back in time: Reload does `reload`. */
  gaveUp(reload: () => void): void {
    this.reload = reload;
    this.reloadButton.hidden = false;
    this.reveal();
    this.reloadButton.focus();
  }

  restored(): void {
    this.hide();
  }
}
