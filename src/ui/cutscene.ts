import { npcDef, type NpcId } from '../people/cast';
import { scrub } from './scrub';

// The cutscene overlay: the letterbox bars, the subtitles, the title card, the fades and the hold-to-skip ring. It only
// draws what a frame says (the player makes the frame from the scene and the skip hold); it never reads the game, and
// it takes no touches, so the scene underneath and the touch layer's Skip finger are never covered by it.

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A subtitle: who says it, as a name to show (null for a voice with none), and what they say. */
export interface OverlayLine {
  who: string | null;
  text: string;
}

/**
 * What to show now. `letterbox` is one bar's share of the screen's height, already eased by the scene (0 with no bars,
 * CONFIG.SCENES.letterbox when they are in): the overlay draws it as given. `fade` is a black veil and `flash` a white
 * one, each 0..1; `skip` is the hold's progress, 0..1. `line` is the scene's own subtitle; `live` is the strip for `say` cues, which can run beside it.
 * `filming` is whether a scene is playing: only then is there anything to skip, so only then do the skip hint and its
 * ring show (a `say` line in play has none), and only then does the `filming` class on the overlay hide the crosshair.
 */
export interface OverlayFrame {
  letterbox: number;
  line: OverlayLine | null;
  fade: number;
  flash: number;
  card: string | null;
  skip: number;
  live: OverlayLine | null;
  filming: boolean;
}

/** The name to show for a speaker: the cast's, yours once you have one, or none. */
export function speakerName(who: NpcId | 'you' | null, name: string | null): string | null {
  if (who === null) return null;
  return who === 'you' ? name : npcDef(who).name;
}

/** The skip hint: the key on a keyboard, the on-screen button on touch. */
export const skipLabel = (touch: boolean): string => (touch ? 'Hold Skip' : 'Hold Space to skip');

/** One bar's height in pixels for a screen `height` tall: `share` of it, rounded, never below 0. */
export const letterboxPx = (height: number, share: number): number => Math.max(0, Math.round(share * height));

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** A subtitle row: the speaker's name, if any, then what they say. */
class SubRow {
  readonly el: HTMLElement;
  private readonly who: HTMLElement;
  private readonly text: HTMLElement;
  private key: string | null = null;

  constructor(doc: Document, className: string) {
    this.el = div(doc, `cutscene-row ${className}`);
    this.who = this.el.appendChild(div(doc, 'cutscene-who'));
    this.text = this.el.appendChild(div(doc, 'cutscene-text'));
    this.el.hidden = true;
  }

  set(line: OverlayLine | null): void {
    const key = line === null ? null : `${line.who ?? ''}\n${line.text}`;
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = line === null;
    if (line === null) return;
    this.who.textContent = scrub(line.who ?? ''); // beta stage 10: a deleted name is blank squares
    this.who.hidden = line.who === null;
    this.text.textContent = scrub(line.text);
  }
}

export class CutsceneOverlay {
  private readonly root: HTMLElement;
  private readonly doc: Document;
  private readonly win: Window | null;
  private readonly topBar: HTMLElement;
  private readonly botBar: HTMLElement;
  private readonly fadeEl: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly cardEl: HTMLElement;
  private readonly skipEl: HTMLElement;
  private readonly skipText: HTMLElement;
  private readonly line: SubRow;
  private readonly live: SubRow;
  /** What is on the page now, so a frame that changes nothing touches nothing. */
  private shown = { bar: -1, fade: -1, flash: -1, skip: -1, card: null as string | null, label: '', filming: null as boolean | null };

  constructor(uiRoot: HTMLElement) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.win = doc.defaultView;
    this.root = div(doc, 'cutscene');
    this.root.hidden = true;
    this.fadeEl = div(doc, 'cutscene-fade');
    this.flashEl = div(doc, 'cutscene-flash');
    this.topBar = div(doc, 'cutscene-bar cutscene-bar-top');
    this.botBar = div(doc, 'cutscene-bar cutscene-bar-bottom');
    this.cardEl = div(doc, 'cutscene-card');
    const subs = div(doc, 'cutscene-subs');
    subs.setAttribute('aria-live', 'polite');
    this.line = new SubRow(doc, 'cutscene-line');
    this.live = new SubRow(doc, 'cutscene-live');
    subs.append(this.live.el, this.line.el);
    this.skipEl = div(doc, 'cutscene-skip');
    this.skipText = div(doc, 'cutscene-skip-label');
    this.skipEl.append(this.skipText, div(doc, 'cutscene-skip-ring'));
    this.root.append(this.fadeEl, this.flashEl, this.topBar, this.botBar, this.cardEl, subs, this.skipEl);
    uiRoot.append(this.root);
  }

  /** Applies a frame, and shows the overlay if it was hidden. */
  show(f: OverlayFrame): void {
    this.root.hidden = false;
    const s = this.shown;

    const bar = letterboxPx(this.win?.innerHeight ?? 0, clamp01(f.letterbox));
    if (bar !== s.bar) {
      s.bar = bar;
      this.topBar.style.height = this.botBar.style.height = `${bar}px`;
      this.root.style.setProperty('--cutscene-bar', `${bar}px`);
    }

    const fade = clamp01(f.fade);
    if (fade !== s.fade) {
      s.fade = fade;
      this.fadeEl.style.opacity = String(fade);
    }
    const flash = clamp01(f.flash);
    if (flash !== s.flash) {
      s.flash = flash;
      this.flashEl.style.opacity = String(flash);
    }

    // The card's words stay in place while it fades out; only the `show` class goes.
    if (f.card !== s.card) {
      s.card = f.card;
      if (f.card !== null) this.cardEl.textContent = scrub(f.card);
      this.cardEl.classList.toggle('show', f.card !== null);
    }

    this.line.set(f.line);
    this.live.set(f.live);

    if (f.filming !== s.filming) {
      s.filming = f.filming;
      this.skipEl.hidden = !f.filming;
      this.root.classList.toggle('filming', f.filming);
    }
    const skip = clamp01(f.skip);
    if (skip !== s.skip) {
      s.skip = skip;
      this.skipEl.style.setProperty('--skip', String(skip));
      this.skipEl.classList.toggle('holding', skip > 0);
    }
    const label = skipLabel(this.doc.documentElement.classList.contains('touch-input'));
    if (label !== s.label) {
      s.label = label;
      this.skipText.textContent = label;
    }
  }

  /** Takes it all down at once and puts it back to nothing. */
  hide(): void {
    this.root.hidden = true;
    this.root.classList.remove('filming');
    this.topBar.style.height = this.botBar.style.height = '0px';
    this.root.style.setProperty('--cutscene-bar', '0px');
    this.fadeEl.style.opacity = this.flashEl.style.opacity = '0';
    this.cardEl.classList.remove('show');
    this.skipEl.style.setProperty('--skip', '0');
    this.skipEl.classList.remove('holding');
    this.line.set(null);
    this.live.set(null);
    this.shown = { bar: -1, fade: -1, flash: -1, skip: -1, card: null, label: '', filming: null };
  }

  dispose(): void {
    this.root.remove();
  }
}
