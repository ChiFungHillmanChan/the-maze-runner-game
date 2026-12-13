import { punct, tr, trf } from '../core/i18n';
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

/** One short line for each preset, under the card's own line (spec §6.3.2, R22g). */
export const PRESET_LINE: Record<Preset, string> = {
  low: 'Fastest. Simpler shadows and grass.',
  medium: 'Balanced. Softer light, normal grass.',
  high: 'Best look at 60 fps on a good computer.',
  ultra: 'Highest detail, for strong graphics cards.',
};

/** What the card's line is made from. */
export interface CardFacts {
  /** The load's test is still to give its answer. */
  testing: boolean;
  /** A phone's one Auto option needs no start-up test. */
  phone?: boolean;
  /** Auto's answer is a measurement of this computer, not a guess (a software chip, a crash's fallback, a test stopped before it measured anything). */
  measured: boolean;
  /** That measurement is of a test stopped part-way (R22s: Play, or the page hidden): so far, and confirmed next load. */
  stopped: boolean;
  chip: string;
  /** The preset the choice stands on, or Custom. */
  preset: Preset | 'custom';
  /** The preset drawn this session when it is not the one the choice stands on (a session drop, a software chip's cap); else null. */
  inForce: Preset | null;
  /** Who chose: Auto, the old Graphics row's High or Low carried over, or the player on this card (Change settings). */
  source: 'auto' | 'kept' | 'yours';
}

/**
 * What the card says: TESTING_LINE until the test's answer comes (R22c); then whether it measured this computer (R22f),
 * or only so far, the test stopped part-way (R22s), and the preset, as Auto's pick (for now, after a stopped test), the
 * player's earlier choice kept, or the player's own (R22g), then, when this session draws another preset, which ('Right
 * now it runs at Low.'). For example 'We tested this computer: Intel(R) UHD Graphics 620. We picked Medium.', or 'We
 * tested this computer so far: Intel(R) UHD Graphics 620. We picked Medium for now.'
 */
export function cardLine(f: CardFacts): string {
  if (f.testing) return TESTING_LINE;
  const now = f.inForce ? trf('Right now it runs at {preset}.', { preset: tr(PRESET_LABEL[f.inForce]) }) : '';
  return [choiceLine(f), now].filter(Boolean).join(punct().space);
}

/** The sentence on who chose what, before any "Right now" (cardLine). Whole sentences, so each language words its own. */
function choiceLine(f: CardFacts): string {
  const name = tr(f.preset === 'custom' ? 'Custom' : PRESET_LABEL[f.preset]);
  const chip = f.chip;
  if (f.source === 'auto') {
    if (f.phone && !f.measured) return trf('Auto chose {chose} without measuring.', { chose: name });
    if (!f.measured) return trf("We couldn't test this computer yet, so we picked {name} for now.", { name });
    return f.stopped
      ? trf('We tested this computer so far: {chip}. We picked {name} for now.', { chip, name })
      : trf('We tested this computer: {chip}. We picked {name}.', { chip, name });
  }
  const tested = !f.measured
    ? tr("We couldn't test this computer yet.")
    : f.stopped ? trf('We tested this computer so far: {chip}.', { chip }) : trf('We tested this computer: {chip}.', { chip });
  const chose = f.source === 'kept' ? trf('We kept your earlier choice: {name}.', { name }) : trf('You chose {name}.', { name });
  return f.phone && !f.measured ? chose : tested + punct().space + chose;
}

/**
 * The one-time Graphics card before the first run: what the test picked and a line on each preset, then Play or Change
 * settings. It stands over the title; Settings opens over it, so it is still up after Back.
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
    const presets = el(doc, 'ul', 'menu-card-presets');
    for (const p of ['low', 'medium', 'high', 'ultra'] as const) {
      const item = el(doc, 'li', '');
      item.append(el(doc, 'b', '', PRESET_LABEL[p]), ` ${PRESET_LINE[p]}`);
      presets.append(item);
    }
    this.playButton = button(doc, 'Play', () => this.play(), 'menu-button menu-primary');
    const row = el(doc, 'div', 'menu-row');
    row.append(this.playButton, button(doc, 'Change settings', () => this.change()));
    box.append(el(doc, 'h2', 'menu-heading', 'Graphics'), this.text, presets, row);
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

  /** New words while it is up: the test finished, or the settings changed under it. */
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
