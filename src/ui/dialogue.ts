import { CAST, type NpcDef, type NpcId } from '../people/cast';
import type { TalkView } from '../people/talk';
import { UNNAMED_NODE } from '../story/castLines';
import { scrub } from './scrub';

// A conversation on screen (spec §6.4, §12): the partner's lines and the replies on offer, over the bottom of the view.
// It only shows and hears; which reply leads where, and what it does, is people/talk's, and the flow is PeopleSystem's.

/**
 * The name plate over a talk: who they are and their job, as the cast words it (the People tab's duty, so the two never
 * disagree). Someone with no duty label, or one the cast does not hold, has no job; one the cast does not hold is named
 * by their id.
 */
export function namePlate(npc: NpcId, cast: readonly Pick<NpcDef, 'id' | 'name' | 'dutyLabel'>[] = CAST): { name: string; job: string | null } {
  const d = cast.find((c) => c.id === npc);
  return { name: d?.name ?? String(npc), job: d?.dutyLabel?.trim() || null };
}

/**
 * The walk-away hint on a desktop: the key, then what it does. Touch mode has the close control instead. X and not Esc,
 * which closes it too: a browser lets the mouse go on every Esc, and the pause menu came up after each talk (blind play,
 * round 7).
 */
export const WALK_AWAY = { key: 'X', text: 'Walk away' } as const;

/** A reply's label: its key and two spaces, then its text. Touch mode has no keys, so no digit. */
export function replyLabel(shown: number, text: string, touch: boolean): string {
  return touch ? text : `${shown + 1}  ${text}`;
}

/** The keys that pick a reply: 1 to 4, on the top row or the number pad. */
const DIGIT = /^(?:Digit|Numpad)([1-4])$/;

/**
 * What a keydown does to an open panel with `shown` replies on screen: X or Esc closes it, 1 to 4 picks that reply if it is
 * there, and anything else does nothing. A held key's repeats do nothing, so a key held through one node never picks on
 * the next, and neither does a key with Alt (the debug time keys), Ctrl or Cmd (the browser's).
 */
export function replyKey(e: Pick<KeyboardEvent, 'code' | 'repeat' | 'altKey' | 'ctrlKey' | 'metaKey'>, shown: number): number | 'close' | null {
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return null;
  if (e.code === 'Escape' || e.code === 'KeyX') return 'close';
  const digit = DIGIT.exec(e.code);
  if (!digit) return null;
  const pick = Number(digit[1]) - 1;
  return pick < shown ? pick : null;
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

const span = (doc: Document, className: string, text = ''): HTMLSpanElement =>
  Object.assign(doc.createElement('span'), { className, textContent: text });

/**
 * The talk panel, one layer of a run's UI. While it is open its own keydown listener takes 1 to 4 (the reply shown
 * there) and X or Esc (it closes, then onClose), as replyKey says; a click or tap on a reply takes that one, and in touch
 * mode a tap on its close control does as Esc does. As tall as the talk needs, up to the screen (the bottom 40% in the
 * compact layout): the lines scroll inside it when they do not fit, and in touch mode the replies do too (except in the
 * compact layout, where they are two columns that all show).
 */
export class DialoguePanel {
  isOpen = false;
  /** A reply was picked: its place on screen, view.replies[shown]. Called inside the click or keydown. */
  onChoose: (shown: number) => void = () => {};
  /** Esc closed the panel, with no reply picked. */
  onClose: (back: boolean) => void = () => {};
  private readonly root: HTMLElement;
  private readonly lines: HTMLElement;
  private readonly replies: HTMLElement;
  /** Touch mode's Esc (ruling P2-R17): it walks away, with nothing picked. Hidden on a desktop, where Esc does it. */
  private readonly leave: HTMLButtonElement;
  /** A desktop's walk-away hint, "X Walk away", always in sight there; hidden in touch mode, where the close control is. */
  private readonly foot: HTMLElement;
  /** Replies on screen now. */
  private shown = 0;

  constructor(uiRoot: HTMLElement, private readonly doc: Document = uiRoot.ownerDocument) {
    this.root = div(doc, 'dialogue');
    this.root.hidden = true;
    const box = this.root.appendChild(div(doc, 'dialogue-box'));
    box.setAttribute('role', 'dialog');
    this.lines = box.appendChild(div(doc, 'dialogue-lines'));
    this.lines.addEventListener('scroll', this.markMore, { passive: true });
    this.replies = box.appendChild(div(doc, 'dialogue-replies'));
    this.foot = box.appendChild(div(doc, 'dialogue-foot'));
    this.foot.append(span(doc, 'dialogue-key', WALK_AWAY.key), ` ${WALK_AWAY.text}`);
    this.leave = box.appendChild(Object.assign(doc.createElement('button'), { className: 'dialogue-close', type: 'button', textContent: '×' }));
    this.leave.setAttribute('aria-label', 'Leave');
    this.leave.hidden = true;
    this.leave.addEventListener('click', () => {
      this.leave.blur();
      if (this.isOpen) this.walkAway(true);
    });
    uiRoot.append(this.root);
    doc.addEventListener('keydown', this.onKeyDown);
  }

  /**
   * Shows `view` from `name`: open, or the next node of a talk already open. The name plate, the name and the job,
   * heads the first line. On a desktop each reply leads with its key and "X Walk away" shows under them. In touch mode
   * the replies have no digit, the close control shows in a gutter of its own instead of the hint, and the rows are tall
   * enough for a thumb (the replies scroll when they do not all fit).
   */
  open(name: string, view: TalkView, touch: boolean): void {
    const doc = this.doc;
    this.isOpen = true;
    this.root.hidden = false;
    this.root.className = touch ? 'dialogue dialogue-touch' : 'dialogue';
    this.leave.hidden = !touch;
    this.foot.hidden = touch;
    const plate = div(doc, 'dialogue-plate');
    // The beta's unnamed character (a cut person playing them) has no job: their actor's old one would give them away.
    const job = view.node === UNNAMED_NODE ? null : namePlate(view.npc).job;
    plate.append(span(doc, 'dialogue-name', scrub(name))); // beta stage 10: a deleted name is blank squares
    if (job !== null) plate.append(span(doc, 'dialogue-job', job));
    const lines = view.lines.length > 0 ? view.lines : [''];
    this.lines.replaceChildren(plate, ...lines.map((text) => Object.assign(doc.createElement('p'), { className: 'dialogue-line', textContent: scrub(text) })));
    this.lines.scrollTop = 0;
    this.replies.scrollTop = 0;
    this.replies.replaceChildren(...view.replies.map((r, shown) => {
      const b = Object.assign(doc.createElement('button'), { className: 'dialogue-reply', type: 'button' });
      // The label as replyLabel words it; on a desktop its key goes in a cap of its own, the text (two spaces and all) after it.
      const label = replyLabel(shown, scrub(r.text), touch);
      if (touch) b.textContent = label;
      else {
        const k = String(shown + 1);
        b.append(span(doc, 'dialogue-reply-key', k), span(doc, 'dialogue-reply-text', label.slice(k.length)));
      }
      b.addEventListener('click', () => {
        b.blur(); // a focused button would take the next Space or Enter as another click
        if (this.isOpen) this.onChoose(shown);
      });
      return b;
    }));
    this.shown = view.replies.length;
    this.markMore();
  }

  /**
   * Whether the lines run on below the box's foot, marked by a fade there (`dialogue-more`) until they are scrolled to
   * their end (the beta's play-test, 2026-12-02: a first talk at 568x320 showed cut through a line, with no sign of more).
   */
  private readonly markMore = (): void => {
    const l = this.lines;
    l.classList.toggle('dialogue-more', l.scrollHeight - l.scrollTop - l.clientHeight > 1);
  };

  close(): void {
    this.isOpen = false;
    this.root.hidden = true;
    this.shown = 0;
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    const key = replyKey(e, this.shown);
    if (key === null) return;
    e.preventDefault();
    if (key === 'close') this.walkAway(e.code !== 'Escape');
    else this.onChoose(key);
  };

  /**
   * X, Esc or the close control: the panel closes with no reply picked, and onClose says so. `back`: the run may take
   * the mouse again in that press, which the browser refuses after Esc.
   */
  private walkAway(back: boolean): void {
    this.close();
    this.onClose(back);
  }
}
