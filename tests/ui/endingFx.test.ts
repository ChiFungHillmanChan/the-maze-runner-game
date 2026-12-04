import { expect, test } from 'vitest';
import { NO_SCREENS, fxScreens, type FxScreens } from '../../src/story/endingFx';
import { EndingFxView } from '../../src/ui/endingFx';

// The endings' special screens (beta stage 11, ui/endingFx) on a stand-in DOM: each screen shows its text and state,
// written only when it changes; hide() puts every one away; dispose() takes the view off the page.

class El {
  className = '';
  hidden = false;
  kids: El[] = [];
  parent: El | null = null;
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  writes = 0;
  private text = '';
  readonly classes = new Set<string>();
  readonly classList = {
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    toggle: (c: string, on?: boolean) => ((on ?? !this.classes.has(c)) ? this.classes.add(c) : this.classes.delete(c)),
    contains: (c: string) => this.classes.has(c),
  };
  constructor(readonly ownerDocument: Doc, readonly tag: string) {}
  get textContent(): string {
    return this.text + this.kids.map((k) => k.textContent).join('');
  }
  set textContent(v: string) {
    this.text = v;
    this.kids = [];
    this.writes++;
  }
  append(...cs: El[]): void {
    for (const c of cs) (c.parent = this), this.kids.push(c);
  }
  appendChild(c: El): El {
    this.append(c);
    return c;
  }
  replaceChildren(...cs: El[]): void {
    this.kids = [];
    this.append(...cs);
  }
  remove(): void {
    if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  removeAttribute(k: string): void {
    delete this.attrs[k];
  }
  private has(cls: string): boolean {
    return this.className.split(' ').includes(cls) || (this.attrs.class ?? '').split(' ').includes(cls);
  }
  find(cls: string): El | undefined {
    return this.all(cls)[0];
  }
  all(cls: string): El[] {
    return [...(this.has(cls) ? [this] : []), ...this.kids.flatMap((k) => k.all(cls))];
  }
}
class Doc {
  createElement(tag: string): El {
    return new El(this, tag);
  }
  createElementNS(_ns: string, tag: string): El {
    return new El(this, tag);
  }
}

const SCREENS = ['endfx-crash', 'endfx-camera', 'endfx-monitor', 'endfx-slip', 'endfx-bar', 'endfx-credits', 'endfx-white'];

function mount(): { root: El; view: EndingFxView; el: El; at: (cls: string) => El } {
  const root = new El(new Doc(), 'div');
  const view = new EndingFxView(root as unknown as HTMLElement);
  const el = root.find('endfx')!;
  return { root, view, el, at: (cls) => el.find(cls)! };
}

/** The screens with only what `s` adds over none up. */
const screens = (s: Partial<FxScreens>): FxScreens => ({ ...NO_SCREENS, ...s });
/** The screens that show now. */
const upNow = (at: (cls: string) => El): string[] => SCREENS.filter((c) => !at(c).hidden);

test('mounted on the ui root, hidden, every screen down; the view is its root', () => {
  const { root, view, el, at } = mount();
  expect(root.kids).toEqual([el]);
  expect(view.el).toBe(el);
  expect(el.hidden).toBe(true);
  expect(upNow(at)).toEqual([]);
  view.show(NO_SCREENS);
  expect(el.hidden).toBe(true);
});

test("Not Responding: black, and the system's message, exactly", () => {
  const { view, el, at } = mount();
  view.show(fxScreens({ crash: { state: 'on', at: 0, over: 0 } }, 1, { items: 0 }));
  expect([el.hidden, upNow(at)]).toEqual([false, ['endfx-crash']]);
  expect(at('endfx-crash-text').textContent).toBe('Level_01 is not responding.');
  // The same frame again writes nothing.
  const writes = at('endfx-crash-text').writes;
  view.show(screens({ crash: 'Level_01 is not responding.' }));
  expect(at('endfx-crash-text').writes).toBe(writes);
});

test('the camera and the monitor go up and down on their own', () => {
  const { view, el, at } = mount();
  view.show(screens({ camera: true }));
  expect(upNow(at)).toEqual(['endfx-camera']);
  expect(at('endfx-camera-icon').attrs).toMatchObject({ viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  view.show(screens({ monitor: true }));
  expect(upNow(at)).toEqual(['endfx-monitor']);
  view.show(screens({ camera: true, monitor: true }));
  expect(upNow(at)).toEqual(['endfx-camera', 'endfx-monitor']);
  view.show(NO_SCREENS);
  expect([el.hidden, upNow(at)]).toEqual([true, []]);
});

test("the slip shows its lines as written, one to a line; Off the Map's log for `out`", () => {
  const { view, at } = mount();
  view.show(fxScreens({ slip: { state: 'double', at: 0, over: 0 } }, 1, { items: 0 }));
  expect(upNow(at)).toEqual(['endfx-slip']);
  expect(at('endfx-slip').textContent).toBe('REMOVED  Protagonist.\nADDED    Protagonist (v0.2 restored).');
  expect(at('endfx-slip').className.split(' ')).toContain('dev-slip'); // beta 15b: the run's patch slip's look
  const writes = at('endfx-slip').writes;
  view.show(fxScreens({ slip: { state: 'double', at: 0, over: 0 } }, 2, { items: 0 })); // new arrays, the same lines
  expect(at('endfx-slip').writes).toBe(writes);
  view.show(fxScreens({ slip: { state: 'out', at: 0, over: 0 } }, 1, { items: 0 }));
  expect(at('endfx-slip').textContent).toBe('Bot disconnected. Test ran a lot faster.');
});

test("Recycle Bin's bar: its label with the count, and the fill as wide as its value", () => {
  const { view, at } = mount();
  const bar = { bar: { state: 'on', at: 0, over: 10 } };
  view.show(fxScreens(bar, 5, { items: 11 }));
  expect(upNow(at)).toEqual(['endfx-bar']);
  expect(at('cut-bar-label').textContent).toBe('Emptying _cut/ (11 items)');
  expect(at('cut-bar-fill').style.width).toBe('50%');
  view.show(fxScreens(bar, 10, { items: 11 }));
  expect(at('cut-bar-fill').style.width).toBe('100%');
  view.show(fxScreens(bar, 0.25, { items: 11 }));
  expect(at('cut-bar-fill').style.width).toBe('2.5%');
  const writes = at('cut-bar-label').writes;
  view.show(fxScreens(bar, 0.5, { items: 11 }));
  expect(at('cut-bar-label').writes).toBe(writes); // the label, unchanged, is not written again
  view.show(screens({ bar: { label: 'x', value: 7 } }));
  expect(at('cut-bar-fill').style.width).toBe('100%'); // a value past full is full
});

test("MAZE!!'s credits: every line laid out, the first `shown` up", () => {
  const { view, at } = mount();
  const credits = { credits: { state: 'on', at: 0, over: 8 } };
  view.show(fxScreens(credits, 0, { items: 0 }));
  expect(upNow(at)).toEqual(['endfx-credits']);
  const lines = at('endfx-credits').all('endfx-credit');
  expect(lines.map((l) => l.textContent)).toEqual(['MAZE!!', 'Made by mzkid99', 'Thanks for playing!', '(c) 2009']);
  expect(lines.map((l) => l.classes.has('shown'))).toEqual([true, false, false, false]);
  view.show(fxScreens(credits, 4, { items: 0 }));
  expect(at('endfx-credits').all('endfx-credit')).toEqual(lines); // the same lines, not built again
  expect(lines.map((l) => l.classes.has('shown'))).toEqual([true, true, true, false]);
  view.show(fxScreens(credits, 8, { items: 0 }));
  expect(lines.filter((l) => l.classes.has('shown'))).toHaveLength(4);
});

test("White's void: as opaque as its value, down at 0", () => {
  const { view, el, at } = mount();
  const white = { white: { state: 'on', at: 0, over: 2 } };
  view.show(fxScreens(white, 1, { items: 0 }));
  expect([upNow(at), at('endfx-white').style.opacity]).toEqual([['endfx-white'], '0.5']);
  view.show(fxScreens(white, 2, { items: 0 }));
  expect(at('endfx-white').style.opacity).toBe('1');
  view.show(screens({ white: 0 }));
  expect([el.hidden, at('endfx-white').hidden]).toEqual([true, true]);
});

test('hide() puts every screen away, and the next show draws them again; dispose() takes the view off', () => {
  const { root, view, el, at } = mount();
  const all = screens({
    crash: 'Level_01 is not responding.', camera: true, monitor: true, slip: ['a', 'b'], bar: { label: 'bar', value: 0.5 },
    credits: { lines: ['MAZE!!'], shown: 1 }, white: 1,
  });
  view.show(all);
  expect([el.hidden, upNow(at)]).toEqual([false, SCREENS]);
  view.hide();
  expect([el.hidden, upNow(at)]).toEqual([true, []]);
  view.hide();
  expect(el.hidden).toBe(true);
  view.show(all);
  expect([el.hidden, upNow(at)]).toEqual([false, SCREENS]);
  view.dispose();
  expect(root.kids).toEqual([]);
});
