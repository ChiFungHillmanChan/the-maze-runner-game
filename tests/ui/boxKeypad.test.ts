import { expect, test } from 'vitest';
import { BACK, BoxKeypad, KEYPAD_HINT, KEYPAD_LENGTH, KEYPAD_TITLE, KEY_IT, STEP_AWAY, keypadKey } from '../../src/ui/boxKeypad';

// The box's keypad: its one pure key rule, then the panel itself on just enough of a DOM to drive it (Node has none),
// the same stand-in as the name entry's test.

test('a letter adds itself in upper case, up to five', () => {
  expect(keypadKey('a', '')).toEqual({ code: 'A', submit: null, cancel: false });
  expect(keypadKey('Q', 'ABCD').code).toBe('ABCDQ');
  expect(keypadKey('x', 'ABCDE')).toEqual({ code: 'ABCDE', submit: null, cancel: false });
});

test('Backspace drops the last letter, Enter submits only a full code, and Escape cancels', () => {
  expect(keypadKey('Backspace', 'AB').code).toBe('A');
  expect(keypadKey('Backspace', '')).toEqual({ code: '', submit: null, cancel: false });
  expect(keypadKey('Enter', 'SLICO')).toEqual({ code: 'SLICO', submit: 'SLICO', cancel: false });
  expect(keypadKey('Enter', 'SLI')).toEqual({ code: 'SLI', submit: null, cancel: false });
  expect(keypadKey('Escape', 'AB')).toEqual({ code: 'AB', submit: null, cancel: true });
});

test('any other key changes nothing', () => {
  for (const key of ['1', 'ArrowUp', 'é', ' ', 'Tab', 'Shift', 'ab']) expect(keypadKey(key, 'AB'), key).toEqual({ code: 'AB', submit: null, cancel: false });
});

// A DOM with events: elements with children, attributes, listeners and bubbling (stopPropagation holds an event back).

interface Ev {
  type: string;
  key: string;
  code?: string;
  repeat?: boolean;
  metaKey?: boolean;
  target?: El;
  stopped: boolean;
  defaultPrevented: boolean;
  stopPropagation(): void;
  preventDefault(): void;
}

class El {
  className = '';
  textContent = '';
  hidden = false;
  disabled = false;
  type = '';
  id = '';
  tabIndex = 0;
  kids: El[] = [];
  parent: El | null = null;
  readonly attrs: Record<string, string> = {};
  private readonly listeners = new Map<string, { fn: (e: Ev) => void; capture: boolean }[]>();
  constructor(readonly ownerDocument: { activeElement: El | null } | null, readonly tag = 'div') {}
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  /** As a browser does: with nothing focused, the body is the active element. */
  blur(): void {
    const doc = this.ownerDocument as { activeElement: El | null; body?: El } | null;
    if (doc?.activeElement === this) doc.activeElement = doc.body ?? null;
  }
  contains(o: El | null): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
  }
  remove(): void {
    if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this);
    this.parent = null;
  }
  addEventListener(type: string, fn: (e: Ev) => void, capture = false): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), { fn, capture }]);
  }
  removeEventListener(type: string, fn: (e: Ev) => void, capture = false): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((l) => l.fn !== fn || l.capture !== capture));
  }
  /** Fires `type` here the way a browser does: down the tree (capture listeners), then up it (the rest), until something stops it. */
  fire(type: string, init: { key?: string; code?: string; repeat?: boolean; metaKey?: boolean } = {}): Ev {
    const e: Ev = {
      key: '', ...init, type, target: this, stopped: false, defaultPrevented: false,
      stopPropagation() { this.stopped = true; },
      preventDefault() { this.defaultPrevented = true; },
    };
    const path: El[] = [];
    for (let at: El | null = this; at; at = at.parent) path.push(at);
    const run = (at: El, capture: boolean): void => (at.listeners.get(type) ?? []).filter((l) => l.capture === capture).forEach((l) => !e.stopped && l.fn(e));
    for (const at of [...path].reverse()) if (!e.stopped) run(at, true);
    for (const at of path) if (!e.stopped) run(at, false);
    return e;
  }
  all(pred: (e: El) => boolean): El[] {
    return this.kids.flatMap((k) => [...(pred(k) ? [k] : []), ...k.all(pred)]);
  }
  has(cls: string): boolean {
    return this.className.split(' ').includes(cls);
  }
}

function build() {
  const doc: El & { createElement(tag: string): El; activeElement: El | null; body: El } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag), activeElement: null as El | null, body: null as unknown as El,
  });
  const body = doc.appendChild(new El(doc, 'body'));
  doc.body = body;
  doc.activeElement = body; // nothing focused, as in a run
  const ui = body.appendChild(new El(doc));
  const reached: string[] = [];
  // The game's listeners: on the document, bubbling (Input), and on the ui layer.
  for (const t of ['keydown', 'keyup']) {
    ui.addEventListener(t, (e) => void reached.push(`${t}:${e.key}`));
    doc.addEventListener(t, (e) => void reached.push(`${t}:${e.key}`));
  }
  const pad = new BoxKeypad(ui as unknown as HTMLElement);
  const root = ui.kids[0];
  const letters = root.all((e) => e.has('box-keypad-letter'));
  const named = (text: string): El => root.all((e) => e.tag === 'button' && e.textContent === text)[0];
  const done: (string | null)[] = [];
  return {
    ui, body, root, pad, reached, letters, done, doc,
    cells: () => root.all((e) => e.has('box-keypad-cell')).map((c) => c.textContent),
    letter: (l: string): El => letters.find((b) => b.textContent === l)!,
    tap: (word: string): void => [...word].forEach((l) => void letters.find((b) => b.textContent === l)!.fire('click')),
    back: named(BACK), keyIt: named(KEY_IT), away: named(STEP_AWAY),
    open: (): void => pad.open((code) => void done.push(code)),
  };
}

test('open shows the layer with five empty cells and the letters A to Z, under its own words', () => {
  const k = build();
  expect([k.pad.isOpen, k.root.hidden]).toEqual([false, true]);
  k.open();
  expect([k.pad.isOpen, k.root.hidden]).toEqual([true, false]);
  expect(k.root.has('menu') && k.root.has('box-keypad')).toBe(true);
  expect(k.cells()).toEqual(['', '', '', '', '']);
  expect(k.cells()).toHaveLength(KEYPAD_LENGTH);
  expect(k.letters.map((b) => b.textContent).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  expect(k.letters.every((b) => b.tag === 'button' && b.type === 'button')).toBe(true);
  const box = k.root.all((e) => e.attrs.role === 'dialog')[0];
  const title = k.root.all((e) => e.has('box-keypad-title'))[0];
  expect([title.textContent, box.attrs['aria-labelledby'], box.attrs['aria-modal']]).toEqual([KEYPAD_TITLE, title.id, 'true']);
  expect(k.root.all((e) => e.has('box-keypad-hint'))[0].textContent).toBe(KEYPAD_HINT);
  expect(KEYPAD_TITLE).toBe('The box'); // a lower-case b, always
  expect(k.root.all((e) => e.has('box-keypad-foot'))[0].kids.map((b) => b.textContent)).toEqual(['Back', 'Key it', 'Step away']);
  expect(k.keyIt.has('menu-primary')).toBe(true);
});

test("tapping five letters fills the cells, and 'Key it' is enabled only at five", () => {
  const k = build();
  k.open();
  expect(k.keyIt.disabled).toBe(true);
  k.tap('SLIC');
  expect(k.cells()).toEqual(['S', 'L', 'I', 'C', '']);
  expect(k.keyIt.disabled).toBe(true);
  k.tap('O');
  expect(k.cells()).toEqual(['S', 'L', 'I', 'C', 'O']);
  expect(k.keyIt.disabled).toBe(false);
  k.tap('X'); // a sixth letter has nowhere to go
  expect(k.cells()).toEqual(['S', 'L', 'I', 'C', 'O']);
  expect(k.done).toEqual([]);
});

test("'Key it' closes the pad and hands the five letters over, once; on fewer it does nothing", () => {
  const k = build();
  k.open();
  k.tap('SLIC');
  k.keyIt.fire('click');
  expect([k.pad.isOpen, k.done]).toEqual([true, []]);
  k.tap('O');
  k.keyIt.fire('click');
  expect([k.pad.isOpen, k.root.hidden, k.done]).toEqual([false, true, ['SLICO']]);
  k.keyIt.fire('click'); // a second press after it closed does nothing
  k.tap('A');
  expect(k.done).toEqual(['SLICO']);
});

test("'Step away' closes it with nothing, and Back drops the last letter", () => {
  const k = build();
  k.open();
  k.tap('AB');
  k.back.fire('click');
  expect(k.cells()).toEqual(['A', '', '', '', '']);
  k.back.fire('click');
  k.back.fire('click'); // nothing left to drop
  expect(k.cells()).toEqual(['', '', '', '', '']);
  k.tap('ABCDE');
  k.away.fire('click');
  expect([k.pad.isOpen, k.done]).toEqual([false, [null]]);
});

test('typed, it is the same pad: letters in either case, Backspace, Enter to key it, Escape to step away', () => {
  const k = build();
  k.open();
  for (const key of ['s', 'L', 'x', 'Backspace', 'i', 'c']) k.body.fire('keydown', { key });
  expect(k.cells()).toEqual(['S', 'L', 'I', 'C', '']);
  expect(k.body.fire('keydown', { key: 'Enter' }).defaultPrevented).toBe(true); // four letters: nothing, and no button's click
  expect([k.pad.isOpen, k.done]).toEqual([true, []]);
  k.body.fire('keyup', { key: 'Enter' });
  k.body.fire('keydown', { key: 'o' });
  k.body.fire('keydown', { key: 'Enter' });
  expect([k.pad.isOpen, k.done]).toEqual([false, ['SLICO']]);
  k.open();
  expect(k.cells()).toEqual(['', '', '', '', '']); // opened again, it starts empty
  k.body.fire('keydown', { key: 'a' });
  k.body.fire('keydown', { key: 'Escape' });
  expect([k.pad.isOpen, k.done]).toEqual([false, ['SLICO', null]]);
});

test('while it is open no key reaches the game, and once closed or disposed the keys go to the game again', () => {
  const k = build();
  k.open();
  for (const key of ['w', 'a', 's', 'd', 'e', ' ', 'c', 'Tab', '1', 'ArrowUp']) {
    for (const from of [k.body, k.letter('W'), k.keyIt]) {
      expect(from.fire('keydown', { key }).stopped, key).toBe(true);
      expect(from.fire('keyup', { key }).stopped, key).toBe(true);
    }
  }
  expect(k.reached).toEqual([]);
  k.away.fire('click');
  expect(k.body.fire('keydown', { key: 'w' }).stopped).toBe(false);
  expect(k.reached).toEqual(['keydown:w']); // the document's listener (the game's Input) hears it
  k.reached.length = 0;
  k.open();
  k.pad.dispose();
  k.body.fire('keyup', { key: 'w' });
  expect(k.reached).toEqual(['keyup:w']);
});

test('a key held down from before it opened (the E that used the box) keys nothing as it repeats', () => {
  const k = build();
  k.open();
  for (let i = 0; i < 4; i++) k.body.fire('keydown', { key: 'e', code: 'KeyE', repeat: true });
  k.body.fire('keydown', { key: 'Enter', code: 'Enter', repeat: true });
  expect(k.cells()).toEqual(['', '', '', '', '']);
  // Let go and pressed again, here: it keys, and so does its own repeat.
  k.body.fire('keyup', { key: 'e', code: 'KeyE' });
  k.body.fire('keydown', { key: 'e', code: 'KeyE' });
  k.body.fire('keydown', { key: 'e', code: 'KeyE', repeat: true });
  expect(k.cells()).toEqual(['E', 'E', '', '', '']);
  expect(k.reached).toEqual([]);
});

test("a key with the command key is the browser's: it keys nothing, and its default stands", () => {
  const k = build();
  k.open();
  const e = k.body.fire('keydown', { key: 'r', code: 'KeyR', metaKey: true });
  expect([e.defaultPrevented, e.stopped, k.cells()[0]]).toEqual([false, true, '']);
  expect(k.body.fire('keydown', { key: 'F5', code: 'F5' }).defaultPrevented).toBe(false);
  expect(k.body.fire('keydown', { key: 'a', code: 'KeyA' }).defaultPrevented).toBe(true);
});

test('dispose removes the panel it added, and its caller is never called', () => {
  const k = build();
  k.open();
  expect(k.ui.kids).toEqual([k.root]);
  k.pad.dispose();
  expect(k.ui.kids).toEqual([]);
  expect(k.done).toEqual([]);
});

test('the pad takes the focus as it opens, on the dialog itself, and gives it back as it closes (UI-12)', () => {
  const k = build();
  const box = k.root.all((e) => e.attrs.role === 'dialog')[0];
  expect(box.tabIndex).toBe(-1); // focused by script; Tab is the pad's own key while it is open
  // Mid-run nothing has the focus: the pad takes it, so a screen reader is inside the dialog, and lets it go after.
  k.open();
  expect(k.doc.activeElement).toBe(box);
  k.away.fire('click');
  expect([k.pad.isOpen, k.doc.activeElement === k.body]).toEqual([false, true]);
  // A button of the page had it (a touch button, say): it has it again, whether the pad was keyed or left.
  const before = k.body.appendChild(new El(k.doc, 'button'));
  before.focus();
  k.open();
  expect(k.doc.activeElement).toBe(box);
  k.tap('SLICO');
  k.keyIt.fire('click');
  expect([k.done.at(-1), k.doc.activeElement === before]).toEqual(['SLICO', true]);
  k.open();
  k.body.fire('keydown', { key: 'Escape', code: 'Escape' });
  expect([k.pad.isOpen, k.doc.activeElement === before]).toEqual([false, true]);
});

test('opened again from inside its own answer (a wrong word), the pad has the focus, and still gives it back to where it first was', () => {
  const k = build();
  const before = k.body.appendChild(new El(k.doc, 'button'));
  before.focus();
  const box = k.root.all((e) => e.attrs.role === 'dialog')[0];
  let again = true;
  const ask = (): void => k.pad.open(() => {
    if (!again) return;
    again = false;
    ask();
  });
  ask();
  k.away.fire('click'); // the answer opens it again at once
  expect([k.pad.isOpen, k.doc.activeElement === box]).toEqual([true, true]);
  k.away.fire('click');
  expect([k.pad.isOpen, k.doc.activeElement === before]).toEqual([false, true]);
});
