import { afterEach, expect, test, vi } from 'vitest';
import { ChapterPick } from '../../src/ui/chapterPick';
import type { ChapterNo } from '../../src/story/ids';

// New Game's chapter pick on a stand-in DOM (Node has none, and the repo runs no jsdom): four chapters, each with its
// line, and Back.

/** Just enough of an element for a menu layer: class, text, hidden, children and click listeners. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  kids: El[] = [];
  parent: El | null = null;
  private readonly clicks: ((e: { stopPropagation(): void }) => void)[] = [];
  constructor(readonly ownerDocument: unknown, readonly tag = 'div') {}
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
  const doc: El & { createElement(tag: string): El; activeElement: null } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag),
    activeElement: null,
  });
  const ui = doc.appendChild(new El(doc));
  const layer = new ChapterPick(ui as unknown as HTMLElement);
  const root = ui.kids[0];
  const buttons = (): El[] => root.all().filter((e) => e.tag === 'button');
  const byText = (text: string): El => buttons().find((b) => b.textContent === text)!;
  return { layer, root, buttons, byText };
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
