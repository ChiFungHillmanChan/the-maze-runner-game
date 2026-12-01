import { afterEach, expect, test, vi } from 'vitest';
import { ChapterPick } from '../../src/ui/chapterPick';
import type { ChapterNo } from '../../src/story/ids';

// New Game's chapter pick on a stand-in DOM (Node has none, and the repo runs no jsdom): four chapters, each with its
// line, and Back.

interface Ev { key?: string; repeat?: boolean; stopPropagation(): void }

/** Just enough of an element for a menu layer: class, text, hidden, children, focus, and click and key listeners. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  tabIndex = 0;
  kids: El[] = [];
  parent: El | null = null;
  private readonly clicks: ((e: Ev) => void)[] = [];
  private readonly keys: ((e: Ev) => void)[] = [];
  constructor(readonly ownerDocument: { activeElement: El | null } | null, readonly tag = 'div') {}
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
  }
  addEventListener(type: string, fn: (e: Ev) => void): void {
    (type === 'keydown' ? this.keys : this.clicks).push(fn);
  }
  removeEventListener(type: string, fn: (e: Ev) => void): void {
    const list = type === 'keydown' ? this.keys : this.clicks;
    if (list.includes(fn)) list.splice(list.indexOf(fn), 1);
  }
  click(): void {
    for (const fn of this.clicks) fn({ stopPropagation() {} });
  }
  /** A key pressed, heard here (the document's listeners). */
  key(key: string, repeat = false): void {
    for (const fn of [...this.keys]) fn({ key, repeat, stopPropagation() {} });
  }
  get keyListeners(): number {
    return this.keys.length;
  }
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur(): void {
    if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = null;
  }
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
  contains(o: El): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
}

afterEach(() => vi.unstubAllGlobals());

function pick() {
  vi.stubGlobal('HTMLElement', El); // Layer.hide asks whether the focused element is one
  const doc: El & { createElement(tag: string): El; activeElement: El | null } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag),
    activeElement: null as El | null,
  });
  const ui = doc.appendChild(new El(doc));
  // The title behind the pick: its seed field, where Enter starts a New Game.
  const seed = ui.appendChild(new El(doc, 'input'));
  const layer = new ChapterPick(ui as unknown as HTMLElement);
  const root = ui.kids[1];
  const buttons = (): El[] => root.all().filter((e) => e.tag === 'button');
  const byText = (text: string): El => buttons().find((b) => b.textContent === text)!;
  return { layer, root, buttons, byText, doc, seed };
}

test('it shows four chapters, each with its line, and Back', () => {
  const { layer, root, buttons } = pick();
  expect(layer.isOpen).toBe(false);
  layer.show(() => {}, () => {});
  expect(layer.isOpen).toBe(true);
  expect(buttons().map((b) => b.textContent)).toEqual([
    'Chapter 1 · Waking', 'Chapter 2 · Remembering', 'Chapter 3 · The exit', 'Chapter 4 · The bullets', 'Back',
  ]);
  const lines = root.all().filter((e) => e.className === 'chapter-line').map((e) => e.textContent);
  expect(lines).toEqual([
    'From the first day in the maze.',
    'You have passed the trial and carry a map.',
    "Ivo is home, and the walls' moves are known.",
    'The way out is found. Now leave.',
  ]);
  // Each line sits beside its own chapter's button.
  for (const b of buttons().slice(0, 4)) expect(b.parent!.kids.some((k) => k.className === 'chapter-line')).toBe(true);
});

test('a chapter calls onPick once with it and hides the pick', () => {
  const { layer, byText } = pick();
  const picked: ChapterNo[] = [];
  let backs = 0;
  layer.show((ch) => void picked.push(ch), () => void backs++);
  byText('Chapter 3 · The exit').click();
  expect(picked).toEqual([3]);
  expect(layer.isOpen).toBe(false);
  byText('Chapter 3 · The exit').click(); // a second press, the layer already gone
  expect(picked).toEqual([3]);
  expect(backs).toBe(0);
});

test('Back calls onBack once and hides the pick', () => {
  const { layer, byText } = pick();
  const picked: ChapterNo[] = [];
  let backs = 0;
  layer.show((ch) => void picked.push(ch), () => void backs++);
  byText('Back').click();
  byText('Back').click();
  expect(backs).toBe(1);
  expect(picked).toEqual([]);
  expect(layer.isOpen).toBe(false);
});

test('the pick takes the focus as it opens, on its own sheet: Enter no more reaches the seed field behind it, and no chapter is under a held Enter (UI-12)', () => {
  const { layer, root, doc, seed } = pick();
  seed.focus(); // Enter in the seed field opened it
  layer.show(() => {}, () => {});
  const sheet = root.kids[0];
  expect(sheet.className).toBe('menu-box chapters-box');
  expect(sheet.tabIndex).toBe(-1); // takes the focus by script, and is no stop of its own for Tab
  expect(doc.activeElement).toBe(sheet);
  expect(root.contains(doc.activeElement!)).toBe(true);
});

test('Escape goes back as Back does, once, and the focus returns where it was', () => {
  const { layer, doc, seed } = pick();
  const picked: ChapterNo[] = [];
  let backs = 0;
  seed.focus();
  expect(doc.keyListeners).toBe(0); // shut, it listens for no key
  layer.show((ch) => void picked.push(ch), () => void backs++);
  doc.key('Enter');
  doc.key('a');
  expect([layer.isOpen, backs]).toEqual([true, 0]);
  doc.key('Escape', true); // a key still held from before (the Escape that shut something else) is no press here
  expect([layer.isOpen, backs]).toEqual([true, 0]);
  doc.key('Escape');
  expect([layer.isOpen, backs, picked]).toEqual([false, 1, []]);
  expect(doc.activeElement).toBe(seed);
  expect(doc.keyListeners).toBe(0);
  doc.key('Escape');
  expect(backs).toBe(1);
});

test("Back gives the focus back too; a chapter picked lets it go, so the title's field is not live under the run's start", () => {
  const { layer, byText, doc, seed } = pick();
  seed.focus();
  layer.show(() => {}, () => {});
  byText('Back').click();
  expect(doc.activeElement).toBe(seed);
  layer.show(() => {}, () => {});
  byText('Chapter 2 · Remembering').click();
  expect(doc.activeElement).toBeNull();
  expect(doc.keyListeners).toBe(0);
});

test("hidden from outside (a run's start puts it away): it listens for Escape no more, and a later Back gives no stale focus", () => {
  const { layer, doc, seed } = pick();
  let backs = 0;
  seed.focus();
  layer.show(() => {}, () => void backs++);
  layer.hide();
  expect(doc.keyListeners).toBe(0);
  doc.key('Escape');
  expect(backs).toBe(0);
  // Opened again from another button: that one gets the focus back, not the seed field.
  const other = doc.appendChild(new El(doc, 'button'));
  other.focus();
  layer.show(() => {}, () => void backs++);
  doc.key('Escape');
  expect([backs, doc.activeElement === other]).toEqual([1, true]);
});
