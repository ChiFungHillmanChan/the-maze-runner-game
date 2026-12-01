import { afterEach, expect, test, vi } from 'vitest';
import { EndingsBookLayer } from '../../src/ui/endingsTab';
import { Layer } from '../../src/ui/menus';

// Escape on a menu layer (review UI-12): a layer that names what Escape does (its Back or its Close) hears the key on
// the document while it is up, wherever the focus is, and at no other time. On a stand-in DOM (Node has none).

interface Ev { key: string; repeat: boolean }

class El {
  className = '';
  textContent = '';
  innerHTML = '';
  hidden = false;
  type = '';
  kids: El[] = [];
  private readonly clicks: ((e: { stopPropagation(): void }) => void)[] = [];
  constructor(readonly ownerDocument: unknown, readonly tag = 'div') {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  addEventListener(_type: string, fn: (e: { stopPropagation(): void }) => void): void {
    this.clicks.push(fn);
  }
  click(): void {
    this.clicks.forEach((fn) => fn({ stopPropagation() {} }));
  }
  contains(o: El | null): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
}

afterEach(() => void vi.unstubAllGlobals());

function page() {
  vi.stubGlobal('HTMLElement', El); // Layer.hide asks whether the focused element is one
  const keys: ((e: Ev) => void)[] = [];
  const doc = {
    activeElement: null as El | null,
    createElement: (tag: string): El => new El(doc, tag),
    addEventListener: (type: string, fn: (e: Ev) => void): void => void (type === 'keydown' && keys.push(fn)),
    removeEventListener: (_type: string, fn: (e: Ev) => void): void => void (keys.includes(fn) && keys.splice(keys.indexOf(fn), 1)),
  };
  const ui = new El(doc);
  return { ui: ui as unknown as HTMLElement, root: () => ui.kids[0], listeners: () => keys.length, key: (key: string, repeat = false): void => [...keys].forEach((fn) => fn({ key, repeat })) };
}

/** A layer with a way back, and one without. */
class Sheet extends Layer {
  escapes = 0;
  constructor(uiRoot: HTMLElement, escape: boolean) {
    super(uiRoot, 'menu-sheet');
    if (escape) this.onEscape = () => void this.escapes++;
  }
  open(): void {
    this.reveal();
  }
}

test('a layer with an onEscape hears Escape only while it is up, once a press; other keys and a held Escape do nothing', () => {
  const p = page();
  const sheet = new Sheet(p.ui, true);
  expect(p.listeners()).toBe(0);
  p.key('Escape');
  expect(sheet.escapes).toBe(0);
  sheet.open();
  sheet.open(); // shown twice, heard once
  expect(p.listeners()).toBe(1);
  p.key('Enter');
  p.key('Escape', true);
  expect(sheet.escapes).toBe(0);
  p.key('Escape');
  expect(sheet.escapes).toBe(1);
  sheet.hide();
  sheet.hide();
  expect(p.listeners()).toBe(0);
  p.key('Escape');
  expect(sheet.escapes).toBe(1);
});

test('a layer with none listens for no key: Escape is left alone on every other menu', () => {
  const p = page();
  const sheet = new Sheet(p.ui, false);
  sheet.open();
  expect(p.listeners()).toBe(0);
  p.key('Escape');
  expect([sheet.isOpen, sheet.escapes]).toEqual([true, 0]);
  sheet.hide();
  expect(p.listeners()).toBe(0);
});

test("the title's endings book closes on Escape, as its Close does", () => {
  const p = page();
  const book = new EndingsBookLayer(p.ui);
  book.show({});
  expect(book.isOpen).toBe(true);
  p.key('Escape');
  expect([book.isOpen, p.listeners()]).toEqual([false, 0]);
  book.show({});
  p.root().all().find((e) => e.tag === 'button' && e.textContent === 'Close')!.click();
  expect([book.isOpen, p.listeners()]).toEqual([false, 0]);
});
