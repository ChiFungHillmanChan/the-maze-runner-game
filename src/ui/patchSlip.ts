import { tr } from '../core/i18n';
import type { PatchNote } from '../story/devlog';
import { noteHeader, tagOf } from '../story/patches';
import { scrub } from './scrub';

// The patch slip (beta spec §17.3): at each build a printed receipt slides up from the bottom right, `Patch 0.d.b` over
// one line a patch, each tag (FIXED, ADDED, REMOVED, KNOWN, NEXT) in small caps, the line you caused underlined in pink.
// It stays SLIP_SECONDS, the dev's captions not counted, then slides away. A newer build's slip replaces one still up.
// Stepped on real seconds (game/devVoice), so a paused game holds it.

/** How long a slip stays up. */
export const SLIP_SECONDS = 8;
/** ...and at most this long, however much the dev talks over it. */
export const SLIP_MAX = 24;
/** How long it takes to slide away before it hides. */
export const SLIP_OUT_SECONDS = 0.5;

export class PatchSlip {
  readonly root: HTMLElement;
  private readonly head: HTMLElement;
  private readonly list: HTMLElement;
  /** Seconds since the slip was put up, or null while none is; and those of them the dev was talking. */
  private age: number | null = null;
  private talked = 0;
  /** Seconds since it began to slide away, or null while it stays. */
  private gone: number | null = null;

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.root = Object.assign(doc.createElement('div'), { className: 'patch-slip dev-slip', hidden: true });
    this.head = this.root.appendChild(Object.assign(doc.createElement('div'), { className: 'patch-slip-head' }));
    this.list = this.root.appendChild(Object.assign(doc.createElement('ul'), { className: 'patch-slip-lines' }));
    uiRoot.append(this.root);
  }

  /** Puts `note`'s slip up (it slides in at the next step). */
  show(note: PatchNote): void {
    const doc = this.root.ownerDocument;
    this.head.textContent = noteHeader(note);
    this.list.replaceChildren(
      ...note.lines.map((l) => {
        const li = Object.assign(doc.createElement('li'), { className: `patch-slip-line${l.mine ? ' mine' : ''}` });
        const full = tr(l.text); // the tags stay as they are in every language
        const tag = tagOf(full);
        if (tag) li.append(Object.assign(doc.createElement('span'), { className: 'patch-slip-tag', textContent: tag }));
        const text = scrub(tag ? full.slice(tag.length).trimStart() : full); // beta stage 10: a deleted name is blank squares
        li.append(Object.assign(doc.createElement('span'), { className: 'patch-slip-text', textContent: text }));
        return li;
      }),
    );
    this.root.classList.remove('up');
    this.root.hidden = false;
    this.age = this.talked = 0;
    this.gone = null;
  }

  /**
   * Real seconds on: slides up after its first frame down, away once it has had SLIP_SECONDS to be read, hidden once gone.
   * While the dev is `talking` they do not count (three blind players wrote of two texts at once), up to SLIP_MAX in all.
   */
  step(realDt: number, talking = false): void {
    if (this.age === null) return;
    if (this.age === 0 && realDt > 0) this.root.classList.add('up');
    this.age += realDt;
    if (talking) this.talked += realDt;
    if (this.gone !== null) this.gone += realDt;
    else if (this.age - this.talked >= SLIP_SECONDS || this.age >= SLIP_MAX) {
      this.root.classList.remove('up');
      this.gone = 0;
    }
    if (this.gone !== null && this.gone >= SLIP_OUT_SECONDS) {
      this.root.hidden = true;
      this.age = null;
    }
  }

  get showing(): boolean {
    return this.age !== null;
  }

  dispose(): void {
    this.root.remove();
  }
}
