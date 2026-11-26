import { expect, test, vi } from 'vitest';
import type { TalkView } from '../../src/people/talk';
import { DialoguePanel, replyKey, replyLabel } from '../../src/ui/dialogue';

// The talk panel's labels and keys: which key picks which reply on screen, and which keys it leaves alone. Then the
// panel itself, on just enough of a DOM to build it (Node has EventTarget but no DOM): its touch-mode close control.

/** An element as the panel uses one: its fields, its children, and click events. */
class El extends EventTarget {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  scrollTop = 0;
  parent: El | null = null;
  readonly kids: (El | string)[] = [];
  private readonly attrs = new Map<string, string>();
  constructor(readonly tag: string) {
    super();
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  appendChild<T extends El>(c: T): T {
    this.append(c);
    return c;
  }
  append(...cs: (El | string)[]): void {
    for (const c of cs) {
      if (c instanceof El) c.parent = this;
      this.kids.push(c);
    }
  }
  replaceChildren(...cs: (El | string)[]): void {
    this.kids.length = 0;
    this.append(...cs);
  }
  remove(): void {
    const at = this.parent ? this.parent.kids.indexOf(this) : -1;
    if (at >= 0) this.parent!.kids.splice(at, 1);
    this.parent = null;
  }
  blur(): void {}
  click(): void {
    this.dispatchEvent(new Event('click'));
  }
  /** This element and every one under it. */
  all(): El[] {
    return [this, ...this.kids.flatMap((k) => (k instanceof El ? k.all() : []))];
  }
  /** Drawn: neither it nor anything it is in is hidden. */
  get shown(): boolean {
    return !this.hidden && (this.parent === null || this.parent.shown);
  }
}

/** A panel built on the stand-in DOM, with its picks and closes counted. */
function panel() {
  const doc = Object.assign(new EventTarget(), { createElement: (tag: string) => new El(tag) });
  const ui = new El('div');
  const p = new DialoguePanel(ui as unknown as HTMLElement, doc as unknown as Document);
  const choose = vi.fn(), close = vi.fn();
  p.onChoose = choose;
  p.onClose = close;
  const find = (className: string): El[] => ui.all().filter((e) => e.className.split(' ').includes(className));
  return { p, doc, ui, choose, close, find };
}

const VIEW: TalkView = { npc: 'rook', node: 'n', lines: ['Easy.'], replies: [{ text: 'Where am I?', index: 0 }, { text: 'Later.', index: 2 }] };

const key = (code: string, more: Partial<Parameters<typeof replyKey>[0]> = {}): Parameters<typeof replyKey>[0] => ({
  code, repeat: false, altKey: false, ctrlKey: false, metaKey: false, ...more,
});

test('a reply reads its key and two spaces, then its text; touch mode has no key, so no digit', () => {
  expect(replyLabel(0, 'Where am I?', false)).toBe('1  Where am I?');
  expect(replyLabel(3, 'Who made them?', false)).toBe('4  Who made them?');
  expect(replyLabel(0, 'Where am I?', true)).toBe('Where am I?');
});

test('1 to 4 pick a reply on screen and Esc walks away; a held key or one with Alt, Ctrl or Cmd does nothing', () => {
  expect(replyKey(key('Digit1'), 3)).toBe(0);
  expect(replyKey(key('Numpad3'), 3)).toBe(2);
  expect(replyKey(key('Digit4'), 3)).toBeNull(); // only three on screen
  expect(replyKey(key('Digit5'), 4)).toBeNull();
  expect(replyKey(key('KeyE'), 3)).toBeNull();
  expect(replyKey(key('Escape'), 2)).toBe('close');
  // A key held through one node never picks on the next.
  expect(replyKey(key('Digit2', { repeat: true }), 3)).toBeNull();
  // Alt+1..3 are the debug time keys; Ctrl and Cmd belong to the browser.
  expect(replyKey(key('Digit1', { altKey: true }), 3)).toBeNull();
  expect(replyKey(key('Digit1', { ctrlKey: true }), 3)).toBeNull();
  expect(replyKey(key('Digit1', { metaKey: true }), 3)).toBeNull();
});

test('in touch mode a close control, "Leave", walks away as Esc does: the panel closes and nothing is picked', () => {
  const { p, choose, close, find } = panel();
  p.open('Rook', VIEW, false);
  // On a desktop Esc walks away, and there is no close control to see.
  expect(find('dialogue-close').filter((e) => e.shown)).toHaveLength(0);
  expect(find('dialogue-reply').map((e) => e.textContent)).toEqual(['1  Where am I?', '2  Later.']);

  p.open('Rook', VIEW, true);
  const [leave] = find('dialogue-close').filter((e) => e.shown);
  expect(leave).toBeDefined();
  expect(leave.tag).toBe('button');
  expect(leave.getAttribute('aria-label')).toBe('Leave');
  expect(find('dialogue-reply').map((e) => e.textContent)).toEqual(['Where am I?', 'Later.']);
  leave.click();
  expect(close).toHaveBeenCalledTimes(1);
  expect(choose).not.toHaveBeenCalled();
  expect(p.isOpen).toBe(false);
  expect(find('dialogue')[0].shown).toBe(false);
  // Closed, it does nothing more.
  leave.click();
  expect(close).toHaveBeenCalledTimes(1);

  // The next talk on a desktop hides it again; a reply still picks.
  p.open('Rook', VIEW, false);
  expect(find('dialogue-close').filter((e) => e.shown)).toHaveLength(0);
  find('dialogue-reply')[1].click();
  expect(choose).toHaveBeenCalledWith(1);
  expect(close).toHaveBeenCalledTimes(1);
});
