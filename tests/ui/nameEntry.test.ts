import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST } from '../../src/people/cast';
import { NameEntry, checkName, nameKey } from '../../src/ui/nameEntry';

// The name entry: its words and its one pure key rule, then the panel itself on just enough of a DOM to drive it (Node has none).

test('Enter confirms the name and is consumed; every other key is typing, consumed too', () => {
  expect(nameKey('Enter', 'Ash')).toEqual({ submit: 'Ash', consumed: true });
  expect(nameKey('Enter', '')).toEqual({ submit: '', consumed: true }); // the entry answers an empty field, not the key rule
  for (const key of ['a', 'w', 'e', ' ', 'c', 'Tab', 'Escape', 'Backspace']) expect(nameKey(key, 'Ash')).toEqual({ submit: null, consumed: true });
});

test('checkName gives the clean name, or one plain reason', () => {
  expect(checkName('  Mary   Jane ')).toEqual({ name: 'Mary Jane' });
  expect(checkName('O’Neil')).toEqual({ name: "O'Neil" });
  for (const raw of ['', '   ']) expect(checkName(raw)).toEqual({ reason: 'Type a name first.' });
  const tooLong = checkName('a'.repeat(CONFIG.NAME.max + 1));
  expect(tooLong).toEqual({ reason: `That's too long: ${CONFIG.NAME.max} letters at most.` });
  expect(checkName('Zoë')).toEqual({ reason: 'Only the letters A to Z, please.' });
  expect(checkName('R2D2')).toEqual({ reason: 'Start with a letter, then use only letters, spaces, hyphens and apostrophes.' });
  expect(checkName('1ash')).toEqual({ reason: 'Start with a letter, then use only letters, spaces, hyphens and apostrophes.' });
});

test("a cast member's name, and 'newcomer', are refused in any case, with one plain line", () => {
  const taken = { reason: 'Someone here already goes by that.' };
  for (const d of CAST) {
    expect(checkName(d.name)).toEqual(taken);
    expect(checkName(` ${d.name.toUpperCase()} `)).toEqual(taken);
    expect(checkName(d.name.toLowerCase())).toEqual(taken);
  }
  expect(checkName('Newcomer')).toEqual(taken);
  expect(checkName('NEWCOMER')).toEqual(taken);
  expect(checkName('Ash')).toEqual({ name: 'Ash' });
});

// A DOM with events: elements with children, attributes, listeners and bubbling (stopPropagation holds an event back).

interface Ev {
  type: string;
  key?: string;
  code?: string;
  repeat?: boolean;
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
  type = '';
  value = '';
  id = '';
  kids: El[] = [];
  parent: El | null = null;
  focused = false;
  readonly attrs: Record<string, string> = {};
  private readonly listeners = new Map<string, { fn: (e: Ev) => void; capture: boolean }[]>();
  constructor(readonly ownerDocument: unknown, readonly tag = 'div') {}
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
  focus(): void {
    const doc = this.ownerDocument as { activeElement?: El | null } | null;
    if (doc?.activeElement) doc.activeElement.focused = false;
    this.focused = true;
    if (doc) doc.activeElement = this;
  }
  select(): void {}
  blur(): void {
    const doc = this.ownerDocument as { activeElement?: El | null } | null;
    this.focused = false;
    if (doc?.activeElement === this) doc.activeElement = null;
  }
  contains(o: El | null): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
  /** Fires `type` here the way a browser does: down the tree (capture listeners), then up it (the rest), until something stops it. */
  fire(type: string, init: { key?: string; code?: string; repeat?: boolean } = {}): Ev {
    const e: Ev = {
      ...init, type, target: this, stopped: false, defaultPrevented: false,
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
  find(pred: (e: El) => boolean): El {
    for (const k of this.kids) {
      if (pred(k)) return k;
      try { return k.find(pred); } catch { /* keep looking */ }
    }
    throw new Error('not found');
  }
  has(cls: string): boolean {
    return this.className.split(' ').includes(cls);
  }
}

function build(): { doc: El & { activeElement: El | null }; ui: El; root: El; entry: NameEntry; input: El; button: El; reason: El; reached: string[]; body: El } {
  const doc: El & { createElement(tag: string): El; activeElement: El | null } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag),
    activeElement: null as El | null,
  });
  const body = doc.appendChild(new El(doc, 'body'));
  const ui = body.appendChild(new El(doc));
  const reached: string[] = [];
  // The game's listeners: on the document, bubbling (Input), and on the ui layer.
  for (const t of ['keydown', 'keyup']) {
    ui.addEventListener(t, (e) => void reached.push(`${t}:${e.key}`));
    doc.addEventListener(t, (e) => void reached.push(`${t}:${e.key}`));
  }
  const entry = new NameEntry(ui as unknown as HTMLElement);
  const root = ui.kids[0];
  return {
    doc, ui, root, entry, reached, body,
    input: root.find((e) => e.tag === 'input'),
    button: root.find((e) => e.tag === 'button'),
    reason: root.find((e) => e.has('name-entry-reason')),
  };
}

test('open shows the field with the suggestion in it, and the button says "That\'s me"', () => {
  const { root, entry, input, button } = build();
  expect([entry.isOpen, root.hidden]).toEqual([false, true]);
  entry.open('Robin', () => {});
  expect([entry.isOpen, root.hidden, input.value, input.focused]).toEqual([true, false, 'Robin', true]);
  expect(button.textContent).toBe("That's me");
});

test('it is a modal dialog, named by its heading, with the hint and the reason describing the field', () => {
  const { root, input } = build();
  const box = root.find((e) => e.attrs.role === 'dialog');
  const title = root.find((e) => e.tag === 'h2'), hint = root.find((e) => e.has('name-entry-hint')), reason = root.find((e) => e.has('name-entry-reason'));
  expect(box.attrs['aria-modal']).toBe('true');
  for (const e of [title, hint, reason]) expect(e.id).not.toBe('');
  expect(box.attrs['aria-labelledby']).toBe(title.id);
  expect(box.attrs['aria-label']).toBeUndefined(); // the visible heading names it, not a copy of it
  expect(input.attrs['aria-describedby']).toBe(`${hint.id} ${reason.id}`);
});

test('Tab keeps focus inside the panel: it moves between the field and the button, either way, and back from the page', () => {
  const { doc, body, entry, input, button, reached } = build();
  entry.open('Robin', () => {});
  expect(doc.activeElement).toBe(input);
  const tab = input.fire('keydown', { key: 'Tab', code: 'Tab' });
  expect(tab.defaultPrevented).toBe(true); // the browser's own Tab would walk out to the page
  expect(doc.activeElement).toBe(button);
  input.fire('keyup', { key: 'Tab', code: 'Tab' });
  expect(button.fire('keydown', { key: 'Tab', code: 'Tab' }).defaultPrevented).toBe(true);
  expect(doc.activeElement).toBe(input);
  input.fire('keyup', { key: 'Tab', code: 'Tab' });
  // Two stops, so Shift+Tab goes the same way round.
  input.fire('keydown', { key: 'Tab', code: 'Tab' });
  expect(doc.activeElement).toBe(button);
  input.fire('keyup', { key: 'Tab', code: 'Tab' });
  // With focus out on the page (a blur, a tap on it), Tab brings it back to the field.
  button.blur();
  expect(doc.activeElement).toBeNull();
  expect(body.fire('keydown', { key: 'Tab', code: 'Tab' }).defaultPrevented).toBe(true);
  expect(doc.activeElement).toBe(input);
  expect(reached).toEqual([]);
});

test('the field turns off autocorrect and autocapitalise, and the browser guesses nothing', () => {
  const { input } = build();
  expect(input.attrs).toMatchObject({ autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false' });
});

test('Enter in the field confirms the name once, closes the panel, and hands the clean name over', () => {
  const { entry, input } = build();
  const names: string[] = [];
  entry.open('Robin', (n) => names.push(n));
  input.value = '  Ash  ';
  const e = input.fire('keydown', { key: 'Enter' });
  expect(e.defaultPrevented).toBe(true);
  expect(names).toEqual(['Ash']);
  expect(entry.isOpen).toBe(false);
  input.fire('keydown', { key: 'Enter' }); // a second Enter after it closed does nothing
  expect(names).toEqual(['Ash']);
});

test('the button confirms the name the same way', () => {
  const { entry, button, input } = build();
  const names: string[] = [];
  entry.open('Robin', (n) => names.push(n));
  input.value = 'Jo';
  button.fire('click');
  expect(names).toEqual(['Jo']);
  expect(entry.isOpen).toBe(false);
});

test('Enter on the button does not also submit from the key rule (the click is the button\'s own)', () => {
  const { entry, button } = build();
  const names: string[] = [];
  entry.open('Robin', (n) => names.push(n));
  button.fire('keydown', { key: 'Enter' });
  expect(names).toEqual([]);
});

test('a refused name keeps the field open with the reason, and typing again clears the reason', () => {
  const { entry, input, button, reason, root } = build();
  const names: string[] = [];
  entry.open('Robin', (n) => names.push(n));
  expect(reason.textContent).toBe('');
  input.value = 'Mara';
  input.fire('keydown', { key: 'Enter' });
  expect(names).toEqual([]);
  expect([entry.isOpen, root.hidden, reason.textContent, input.attrs['aria-invalid']]).toEqual([true, false, 'Someone here already goes by that.', 'true']);
  expect(input.focused).toBe(true);
  input.value = '';
  button.fire('click');
  expect([names, reason.textContent]).toEqual([[], 'Type a name first.']);
  input.value = 'Ma';
  input.fire('input');
  expect([reason.textContent, input.attrs['aria-invalid']]).toEqual(['', 'false']);
  button.fire('click');
  expect(names).toEqual(['Ma']);
});

test('opening again starts clean: no old reason', () => {
  const { entry, input, reason } = build();
  entry.open('Robin', () => {});
  input.value = '1';
  input.fire('keydown', { key: 'Enter' });
  expect(reason.textContent).not.toBe('');
  entry.open('Kai', () => {});
  expect([input.value, reason.textContent]).toEqual(['Kai', '']);
});

test('while it is open no key reaches the game: keydown and keyup stop at the panel, WASD, E, Space and C included', () => {
  const { input, button, entry, reached } = build();
  entry.open('Robin', () => {});
  for (const key of ['w', 'a', 's', 'd', 'e', ' ', 'c', 'Tab', 'Escape']) {
    for (const from of [input, button]) {
      from.fire('keydown', { key });
      from.fire('keyup', { key });
    }
  }
  expect(reached).toEqual([]);
});

test('after a tap on the backdrop or a blur, focus is on the page: keys are still the panel\'s, and Enter still submits', () => {
  const { body, root, entry, input, reached } = build();
  const names: string[] = [];
  entry.open('Robin', (n) => names.push(n));
  // The press on the dim backdrop does not take focus from the field at all.
  expect(root.fire('mousedown').defaultPrevented).toBe(true);
  expect(input.fire('mousedown').defaultPrevented).toBe(false); // a press in the field itself is the field's own
  // And should focus leave anyway (a blur, a tap that moved it to the page), the keys are taken wherever they land.
  for (const key of ['Escape', 'w', 'a', 's', 'd', 'e', ' ', 'c', 'Tab', 'Shift']) {
    for (const from of [body, root]) {
      from.fire('keydown', { key });
      from.fire('keyup', { key });
    }
  }
  expect(reached).toEqual([]);
  input.value = 'Ash';
  const e = body.fire('keydown', { key: 'Enter' });
  expect([e.defaultPrevented, names, entry.isOpen]).toEqual([true, ['Ash'], false]);
});

test('Enter from the page with a refused name keeps the panel open with the reason', () => {
  const { body, entry, input, reason } = build();
  entry.open('Robin', () => {});
  input.value = 'Mara';
  body.fire('keydown', { key: 'Enter' });
  expect([entry.isOpen, reason.textContent]).toEqual([true, 'Someone here already goes by that.']);
});

test('a key held down from before it opened (the Space that skipped the scene) types and submits nothing as it repeats', () => {
  const { entry, input, body, reached } = build();
  const names: string[] = [];
  entry.open('Robin', (n) => names.push(n));
  // The skip's Space is still down: the OS repeats it into the focused field, over the selected suggestion.
  for (let i = 0; i < 5; i++) expect(input.fire('keydown', { key: ' ', code: 'Space', repeat: true }).defaultPrevented).toBe(true);
  expect(body.fire('keydown', { key: 'Escape', code: 'Escape', repeat: true }).defaultPrevented).toBe(true); // Esc skips too
  // An Enter held from before submits nothing either: the suggestion is never taken unasked.
  expect(input.fire('keydown', { key: 'Enter', code: 'Enter', repeat: true }).defaultPrevented).toBe(true);
  expect([names, entry.isOpen]).toEqual([[], true]);
  expect(reached).toEqual([]);
  // Let go and pressed again, here: a space is typed, and so is its own repeat.
  input.fire('keyup', { key: ' ', code: 'Space' });
  expect(input.fire('keydown', { key: ' ', code: 'Space' }).defaultPrevented).toBe(false);
  expect(input.fire('keydown', { key: ' ', code: 'Space', repeat: true }).defaultPrevented).toBe(false);
  // Holding Backspace down to clear the field still deletes as it repeats.
  expect(input.fire('keydown', { key: 'Backspace', code: 'Backspace' }).defaultPrevented).toBe(false);
  expect(input.fire('keydown', { key: 'Backspace', code: 'Backspace', repeat: true }).defaultPrevented).toBe(false);
  // Opened again, it starts afresh: nothing counts as pressed in it yet.
  entry.open('Kai', (n) => names.push(n));
  expect(input.fire('keydown', { key: 'Backspace', code: 'Backspace', repeat: true }).defaultPrevented).toBe(true);
  expect(input.fire('keydown', { key: 'Enter', code: 'Enter' }).defaultPrevented).toBe(true); // a fresh Enter submits
  expect(names).toEqual(['Kai']);
});

test('once the panel is closed or disposed the keys go to the game again', () => {
  const { body, entry, input, reached } = build();
  entry.open('Robin', () => {});
  input.fire('keydown', { key: 'Enter' }); // "Robin": accepted, closed
  body.fire('keydown', { key: 'w' });
  expect(reached).toEqual(['keydown:w']); // the document's listener (the game's Input) hears it
  reached.length = 0;
  entry.open('Kai', () => {});
  entry.dispose();
  body.fire('keyup', { key: 'w' });
  expect(reached).toEqual(['keyup:w']);
});

test('dispose removes the panel it added', () => {
  const { ui, entry, root } = build();
  expect(ui.kids).toEqual([root]);
  entry.dispose();
  expect(ui.kids).toEqual([]);
});
