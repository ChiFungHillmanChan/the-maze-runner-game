import { expect, test } from 'vitest';
import type { PatchNote } from '../../src/story/devlog';
import { DevCaption } from '../../src/ui/devCaption';
import { logHtml } from '../../src/ui/logTab';
import { PatchSlip, SLIP_MAX, SLIP_OUT_SECONDS, SLIP_SECONDS } from '../../src/ui/patchSlip';

// The dev's UI parts (§17.1, §17.3) on a stand-in DOM: the caption, the opening's line, the slip, the Log tab's HTML.

class El {
  className = '';
  hidden = false;
  kids: El[] = [];
  parent: El | null = null;
  attrs: Record<string, string> = {};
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
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  removeAttribute(k: string): void {
    delete this.attrs[k];
  }
  find(cls: string): El | undefined {
    if (this.className.split(' ').includes(cls) || (this.attrs.class ?? '').split(' ').includes(cls)) return this;
    for (const k of this.kids) {
      const f = k.find(cls);
      if (f) return f;
    }
    return undefined;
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
const mount = (): El => new El(new Doc(), 'div');

test("the caption: `dev ▸`, the words as typed, the glyph of the moment; written only on change; hides", () => {
  const root = mount();
  const c = new DevCaption(root as unknown as HTMLElement);
  const strip = root.find('dev-caption')!;
  expect(strip.hidden).toBe(true);
  expect(strip.find('dev-caption-prefix')!.textContent).toBe('dev ▸ ');
  c.show('Lunch.', 'lunch', false);
  const text = strip.find('dev-caption-text')!;
  expect([strip.hidden, text.textContent, c.text]).toEqual([false, 'Lunch.', 'Lunch.']);
  expect(strip.find('dev-glyph-lunch')!.attrs.hidden).toBeUndefined();
  expect(strip.find('dev-glyph-editor')!.attrs.hidden).toBe('');
  const writes = text.writes;
  c.show('Lunch.', 'lunch', false);
  expect(text.writes).toBe(writes);
  c.show('Lunch. Log.', 'lunch', true);
  expect(strip.classes.has('done')).toBe(true);
  c.show('OK.', null, false);
  expect([strip.find('dev-glyph-lunch')!.attrs.hidden, strip.find('dev-glyph-editor')!.attrs.hidden]).toEqual(['', '']);
  c.hide();
  expect([strip.hidden, c.text]).toEqual([true, null]);
});

test("the opening's line types in the middle over the black, apart from the strip", () => {
  const root = mount();
  const c = new DevCaption(root as unknown as HTMLElement);
  const sys = root.find('dev-system')!;
  c.showSystem('Test #0', false);
  expect([sys.hidden, sys.find('dev-system-text')!.textContent, root.find('dev-caption')!.hidden]).toEqual([false, 'Test #0', true]);
  c.showSystem('Test #001 started.', true);
  expect(sys.classes.has('done')).toBe(true);
  c.hideSystem();
  expect([sys.hidden, c.systemLine]).toEqual([true, null]);
  c.dispose();
  expect(root.kids).toEqual([]);
});

const NOTE: PatchNote = {
  day: 2, build: 1,
  lines: [{ id: 'climb.fixed', text: 'FIXED Bot can climb walls.', mine: true, rule: 'P1' }, { id: 'none', text: 'No changes.', mine: false }],
};

test('the slip: the header, a line a patch with its tag apart, yours underlined; up a frame in, away at 8 s, gone after', () => {
  const root = mount();
  const s = new PatchSlip(root as unknown as HTMLElement);
  const slip = root.find('patch-slip')!;
  expect(slip.className).toBe('patch-slip dev-slip'); // beta 15b: its paper is the shared slip's
  expect(slip.hidden).toBe(true);
  s.show(NOTE);
  expect([slip.hidden, slip.classes.has('up'), s.showing]).toEqual([false, false, true]);
  expect(slip.find('patch-slip-head')!.textContent).toBe('Patch 0.2.1');
  const lines = slip.find('patch-slip-lines')!.kids;
  expect(lines.map((l) => l.className)).toEqual(['patch-slip-line mine', 'patch-slip-line']);
  expect(lines[0]!.kids.map((k) => [k.className, k.textContent])).toEqual([['patch-slip-tag', 'FIXED'], ['patch-slip-text', 'Bot can climb walls.']]);
  expect(lines[1]!.kids.map((k) => k.className)).toEqual(['patch-slip-text']);
  s.step(1 / 60);
  expect(slip.classes.has('up')).toBe(true);
  s.step(SLIP_SECONDS);
  expect([slip.classes.has('up'), slip.hidden]).toEqual([false, false]);
  s.step(SLIP_OUT_SECONDS);
  expect([slip.hidden, s.showing]).toEqual([true, false]);
  s.step(0);
  s.show({ ...NOTE, build: 2 }); // a newer slip replaces the one up
  s.show({ ...NOTE, build: 3 });
  expect(slip.find('patch-slip-head')!.textContent).toBe('Patch 0.2.3');
  s.step(0); // a paused frame holds it down
  expect(slip.classes.has('up')).toBe(false);
});

test('the slip stays to be read: the seconds the dev talks over it do not count, but for SLIP_MAX in all', () => {
  const root = mount();
  const s = new PatchSlip(root as unknown as HTMLElement);
  const slip = root.find('patch-slip')!;
  s.show(NOTE);
  s.step(1 / 60);
  s.step(6, true);
  s.step(SLIP_SECONDS - 1);
  expect(slip.classes.has('up')).toBe(true);
  s.step(2);
  expect(slip.classes.has('up')).toBe(false);
  s.show(NOTE);
  s.step(1 / 60, true);
  s.step(SLIP_MAX - 1, true);
  expect(slip.classes.has('up')).toBe(true);
  s.step(2, true); // a dev who never stops does not keep it for good
  expect(slip.classes.has('up')).toBe(false);
});

test('the Log tab: rows by day, the time beside the words, escaped; an empty log says so', () => {
  expect(logHtml([])).toBe('<p class="log-empty">Nothing in the log yet.</p>');
  const html = logHtml([
    { day: 1, time: '18:00', text: "OK. I'm home. Let me read the log…", glyph: 'editor' },
    { day: 2, time: '12:30', text: 'Kit <3', glyph: 'lunch' },
    { day: 2, time: '06:01', text: 'Rollback.', glyph: null },
  ]);
  expect(html).toBe(
    '<h3 class="log-day">Day 1</h3><ol class="log-rows"><li class="log-row log-editor"><span class="log-time">18:00</span><span class="log-text">OK. I&#39;m home. Let me read the log…</span></li></ol>'
    + '<h3 class="log-day">Day 2</h3><ol class="log-rows"><li class="log-row log-lunch"><span class="log-time">12:30</span><span class="log-text">Kit &#60;3</span></li>'
    + '<li class="log-row"><span class="log-time">06:01</span><span class="log-text">Rollback.</span></li></ol>',
  );
});
