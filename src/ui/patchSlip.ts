import { tr } from '../core/i18n';
import type { PatchNote } from '../story/devlog';
import { noteHeader, tagOf } from '../story/patches';
import { scrub } from './scrub';

// The patch slip (beta spec §17.3): at each build a printed receipt slides up from the bottom right, `Patch 0.d.b` over
// one line a patch, each tag (FIXED, ADDED, REMOVED, KNOWN, NEXT) in small caps, the line you caused underlined in pink.
// It stays SLIP_SECONDS, then slides away. A newer build's slip replaces one still up. Stepped on real seconds
// (game/devVoice), so a paused game holds it.

/** How long a slip stays up. */
export const SLIP_SECONDS = 8;
/** How long it takes to slide away before it hides. */
export const SLIP_OUT_SECONDS = 0.5;

export class PatchSlip {
  readonly root: HTMLElement;
  private readonly head: HTMLElement;
  private readonly list: HTMLElement;
  /** Seconds since the slip was put up, or null while none is. */
  private age: number | null = null;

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
    this.age = 0;
  }

  /** Real seconds on: slides up after its first frame down, away at SLIP_SECONDS, hidden once gone. */
  step(realDt: number): void {
    if (this.age === null) return;
    const was = this.age;
    this.age += realDt;
    if (was === 0 && realDt > 0) this.root.classList.add('up');
    if (this.age >= SLIP_SECONDS && was < SLIP_SECONDS) this.root.classList.remove('up');
    if (this.age >= SLIP_SECONDS + SLIP_OUT_SECONDS) {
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
