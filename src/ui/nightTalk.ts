import { BOARD_TABS } from '../story/script/s18';
import { plainLine } from '../story/script/s9';
import type { TalkExchange } from '../story/script/s7night';
import { button, el } from './menus';

// Night 7's talk on the board after "Everyone, together." (beta spec §11.2, S7.4, beta stage 12): the dev's line, as
// their caption typed it, written on the board in their mono hand, and the three replies; every reply is fine. Its
// answer is typed in the dev's caption (the caller's). The dev's layer (the lift's terminal look, 22-lift.css). Esc or
// Close leaves it unanswered for now: the board still has it.

export class NightTalkPanel {
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;
  private readonly doc: Document;
  private readonly said: HTMLElement;
  private readonly replies: HTMLElement;
  private onReply: ((i: number) => void) | null = null;
  private onClose: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.root = uiRoot.appendChild(el(doc, 'div', 'dev-screen night-talk'));
    this.root.hidden = true;
    const box = (this.box = el(doc, 'div', 'dev-screen-box night-talk-box'));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.tabIndex = -1;
    this.said = el(doc, 'div', 'dev-out-line dev-said night-talk-dev');
    this.replies = el(doc, 'div', 'night-talk-replies');
    const foot = el(doc, 'div', 'dev-foot');
    foot.append(button(doc, BOARD_CLOSE, () => this.close(), 'dev-button night-talk-close'));
    box.append(this.said, this.replies, foot);
    this.root.append(box);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Shows exchange `x`; `onReply` hears the reply picked (0 to 2), once, as it closes; `onClose` a close unanswered. */
  open(x: TalkExchange, onReply: (i: number) => void, onClose: () => void): void {
    this.onReply = onReply;
    this.onClose = onClose;
    this.box.setAttribute('aria-label', BOARD_TABS.message);
    this.said.textContent = plainLine(x.dev);
    this.replies.replaceChildren(...x.replies.map((r, i) => {
      const b = button(this.doc, r, () => this.reply(i), 'dev-button night-talk-reply');
      b.setAttribute('data-reply', String(i));
      return b;
    }));
    this.root.hidden = false;
    this.guardKeys(true);
    (this.replies.firstElementChild as HTMLElement | null)?.focus?.();
  }

  close(): void {
    const closed = this.onClose;
    this.hide();
    closed?.();
  }

  dispose(): void {
    this.hide();
    this.root.remove();
  }

  private reply(i: number): void {
    const said = this.onReply;
    this.hide();
    said?.(i);
  }

  private hide(): void {
    this.root.hidden = true;
    this.guardKeys(false);
    this.onReply = this.onClose = null;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.type === 'keydown' && e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }
}

/** The board's Close (the mission board's own word). */
const BOARD_CLOSE = 'Close';
