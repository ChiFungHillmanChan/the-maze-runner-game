import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { CONTENT_NOTICE, ContentNotice } from '../../src/ui/contentNotice';

// The content notice on a stand-in DOM (Node has none, and the repo runs no jsdom), as tests/ui/menus.test.ts builds
// the title: its title, its three lines, and Continue.

/** Just enough of an element for a menu layer: class, text, hidden, attributes, children, focus and click listeners. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  kids: El[] = [];
  parent: El | null = null;
  readonly attrs: Record<string, string> = {};
  private readonly clicks: ((e: { stopPropagation(): void }) => void)[] = [];
  constructor(readonly ownerDocument: { activeElement: El | null }, readonly tag = 'div') {}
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
  addEventListener(_type: string, fn: (e: { stopPropagation(): void }) => void): void {
    this.clicks.push(fn);
  }
  click(): void {
    for (const fn of this.clicks) fn({ stopPropagation() {} });
  }
  focus(): void {
    this.ownerDocument.activeElement = this;
  }
  blur(): void {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
  }
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
  contains(o: El): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
  has(cls: string): boolean {
    return this.className.split(' ').includes(cls);
  }
}

afterEach(() => vi.unstubAllGlobals());

function notice() {
  vi.stubGlobal('HTMLElement', El); // Layer.hide asks whether the focused element is one
  const keys: ((e: { key: string; repeat: boolean }) => void)[] = [];
  const doc = {
    activeElement: null as El | null,
    createElement: (tag: string): El => new El(doc, tag),
    addEventListener: (type: string, fn: (e: { key: string; repeat: boolean }) => void): void => void (type === 'keydown' && keys.push(fn)),
    removeEventListener: (_type: string, fn: (e: { key: string; repeat: boolean }) => void): void => void (keys.includes(fn) && keys.splice(keys.indexOf(fn), 1)),
    /** A key pressed, heard on the document. */
    key: (key: string): void => [...keys].forEach((fn) => fn({ key, repeat: false })),
    keyListeners: (): number => keys.length,
  };
  const ui = new El(doc);
  const layer = new ContentNotice(ui as unknown as HTMLElement);
  const root = ui.kids[0];
  const buttons = (): El[] => root.all().filter((e) => e.tag === 'button');
  return { layer, root, doc, buttons };
}

test('it is hidden at first, on its own layer', () => {
  const { layer, root } = notice();
  expect(layer.isOpen).toBe(false);
  expect(root.has('menu')).toBe(true);
  expect(root.has('menu-notice')).toBe(true);
});

test('shown: "Before you play", the three lines exactly, and one button, Continue, focused', () => {
  const { layer, root, doc, buttons } = notice();
  layer.show(() => {});
  expect(layer.isOpen).toBe(true);
  const box = root.kids[0];
  expect(box.has('menu-box')).toBe(true);
  expect(box.has('notice-box')).toBe(true);
  const h2 = root.all().filter((e) => e.tag === 'h2');
  expect(h2.map((e) => e.textContent)).toEqual(['Before you play']);
  expect(h2[0].has('notice-title')).toBe(true);
  const lines = root.all().filter((e) => e.tag === 'p' && e.has('notice-line'));
  expect(lines.map((e) => e.textContent)).toEqual([...CONTENT_NOTICE.lines]);
  expect(buttons().map((b) => b.textContent)).toEqual(['Continue']);
  expect(buttons()[0].has('menu-primary')).toBe(true);
  expect(doc.activeElement).toBe(buttons()[0]);
});

test('the lines name the violence and the suicide, each in one line', () => {
  expect(CONTENT_NOTICE.lines.filter((l) => /violence/.test(l))).toHaveLength(1);
  expect(CONTENT_NOTICE.lines.filter((l) => /suicide/.test(l))).toHaveLength(1);
});

test('Continue hides it and calls onDone once; a second press calls nothing more', () => {
  const { layer, doc, buttons } = notice();
  let done = 0;
  layer.show(() => void done++);
  buttons()[0].click();
  expect(layer.isOpen).toBe(false);
  expect(done).toBe(1);
  expect(doc.activeElement).toBeNull(); // hiding drops the focus from inside it
  buttons()[0].click();
  expect(done).toBe(1);
});

test('a second show with a new onDone calls only the new one', () => {
  const { layer, buttons } = notice();
  const calls: string[] = [];
  layer.show(() => void calls.push('first'));
  buttons()[0].click();
  layer.show(() => void calls.push('second'));
  expect(layer.isOpen).toBe(true);
  buttons()[0].click();
  expect(calls).toEqual(['first', 'second']);
});

test('the first showing is left only by Continue: Escape does nothing there, and the notice listens for no key (UI-12)', () => {
  const { layer, doc, buttons } = notice();
  let done = 0;
  layer.show(() => void done++);
  expect(doc.keyListeners()).toBe(0);
  doc.key('Escape');
  expect([layer.isOpen, done]).toEqual([true, 0]);
  buttons()[0].click();
  expect([layer.isOpen, done]).toEqual([false, 1]);
});

test("the notice again, from the title's foot: Continue is focused, and Escape closes it as Continue does", () => {
  const { layer, doc, buttons } = notice();
  layer.again();
  expect(layer.isOpen).toBe(true);
  expect(doc.activeElement).toBe(buttons()[0]);
  doc.key('Enter');
  expect(layer.isOpen).toBe(true);
  doc.key('Escape');
  expect(layer.isOpen).toBe(false);
  expect(doc.activeElement).toBeNull();
  expect(doc.keyListeners()).toBe(0);
  layer.again();
  buttons()[0].click();
  expect([layer.isOpen, doc.keyListeners()]).toEqual([false, 0]);
  // A first showing after it (another page's order is the other way round) is acknowledged again: no Escape.
  layer.again();
  layer.show(() => {});
  doc.key('Escape');
  expect(layer.isOpen).toBe(true);
});

test("main shows it before the first title with show, to be acknowledged, and from the title's foot with again", () => {
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  expect(main).toContain('notice: () => contentNotice.again(),');
  expect(main).toMatch(/if \(noticeFirst\(noticeSeen\(kv\), harnessPage\)\) \{\s+contentNotice\.show\(\(\) => \{\s+markNoticeSeen\(kv\);/);
  expect([...main.matchAll(/contentNotice\.(show|again)\(/g)]).toHaveLength(2);
});
