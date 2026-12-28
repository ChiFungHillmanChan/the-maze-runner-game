import { expect, test, vi } from 'vitest';
import { CAST } from '../../src/people/cast';
import type { TalkView } from '../../src/people/talk';
import { unnamedTalk } from '../../src/story/castLines';
import { DialoguePanel, namePlate, replyKey, replyLabel } from '../../src/ui/dialogue';

// The talk panel's labels and keys: which key picks which reply on screen, and which keys it leaves alone. Then the
// panel itself, on just enough of a DOM to build it (Node has EventTarget but no DOM): its touch-mode close control.

/** An element as the panel uses one: its fields, its children, and click events. */
class El extends EventTarget {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  readonly classList = {
    toggle: (c: string, on?: boolean): boolean => {
      const set = new Set(this.className.split(' ').filter(Boolean));
      const want = on ?? !set.has(c);
      if (want) set.add(c);
      else set.delete(c);
      this.className = [...set].join(' ');
      return want;
    },
  };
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
  /** Its text as a page would give it: its own, or its children's run together. */
  get text(): string {
    return this.kids.length === 0 ? this.textContent : this.kids.map((k) => (k instanceof El ? k.text : k)).join('');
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
  expect(replyKey(key('KeyX'), 2)).toBe('close'); // the one the panel names: Esc lets the mouse go too, and pauses
  // A key held through one node never picks on the next.
  expect(replyKey(key('Digit2', { repeat: true }), 3)).toBeNull();
  // Alt+1..3 are the debug time keys; Ctrl and Cmd belong to the browser.
  expect(replyKey(key('Digit1', { altKey: true }), 3)).toBeNull();
  expect(replyKey(key('Digit1', { ctrlKey: true }), 3)).toBeNull();
  expect(replyKey(key('Digit1', { metaKey: true }), 3)).toBeNull();
});

test('X leaves the talk and gives the run back; Esc leaves it to the pause menu', () => {
  const { p, doc, close } = panel();
  for (const [code, back] of [['KeyX', true], ['Escape', false]] as const) {
    p.open('Rook', VIEW, false);
    doc.dispatchEvent(Object.assign(new Event('keydown'), key(code)));
    expect([code, p.isOpen, close.mock.lastCall]).toEqual([code, false, [back]]);
  }
});

test('in touch mode a close control, "Leave", walks away as Esc does: the panel closes and nothing is picked', () => {
  const { p, choose, close, find } = panel();
  p.open('Rook', VIEW, false);
  // On a desktop Esc walks away, and there is no close control to see.
  expect(find('dialogue-close').filter((e) => e.shown)).toHaveLength(0);
  expect(find('dialogue-reply').map((e) => e.text)).toEqual(['1  Where am I?', '2  Later.']);

  p.open('Rook', VIEW, true);
  const [leave] = find('dialogue-close').filter((e) => e.shown);
  expect(leave).toBeDefined();
  expect(leave.tag).toBe('button');
  expect(leave.getAttribute('aria-label')).toBe('Leave');
  expect(find('dialogue-reply').map((e) => e.text)).toEqual(['Where am I?', 'Later.']);
  leave.click();
  expect(close.mock.calls).toEqual([[true]]); // the run may go on in that tap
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

test("namePlate gives the cast's name and job (the People tab's duty), and no job for a newcomer with none", () => {
  const mara = CAST.find((d) => d.id === 'mara')!;
  expect(namePlate('mara')).toEqual({ name: 'Mara', job: mara.dutyLabel });
  expect(namePlate('mara').job).toBe('Healer');
  // Everyone's job is the duty their People-tab card shows, so the two can never disagree.
  for (const d of CAST) expect(namePlate(d.id)).toEqual({ name: d.name, job: d.dutyLabel });
  // A newcomer the cast has given no duty label yet: a name, and no job.
  const cast = [{ id: 'tove' as const, name: 'Tove', dutyLabel: '' }];
  expect(namePlate('tove', cast)).toEqual({ name: 'Tove', job: null });
  expect(namePlate('tove', [{ id: 'tove', name: 'Tove', dutyLabel: '   ' }]).job).toBeNull();
});

test('the plate, the name and then the job, shows once, above the first line, at every node', () => {
  const { p, find } = panel();
  const two: TalkView = { npc: 'mara', node: 'n', lines: ['Twenty-five seconds.', 'Tomorrow you take zone C.'], replies: VIEW.replies };
  for (const touch of [false, true, false]) {
    p.open('Mara', two, touch);
    const [lines] = find('dialogue-lines');
    expect(lines.kids.map((k) => (k as El).className)).toEqual(['dialogue-plate', 'dialogue-line', 'dialogue-line']);
    expect(find('dialogue-plate')).toHaveLength(1);
    const plate = lines.kids[0] as El;
    expect(plate.kids.map((k) => [(k as El).className, (k as El).text])).toEqual([['dialogue-name', 'Mara'], ['dialogue-job', 'Healer']]);
    // The lines carry only what is said: the name is on the plate, not in a line.
    expect(find('dialogue-line').map((e) => e.text)).toEqual(['Twenty-five seconds.', 'Tomorrow you take zone C.']);
  }
  // A node with no line still has its plate.
  p.open('Mara', { ...two, lines: [] }, false);
  expect(find('dialogue-lines')[0].kids.map((k) => (k as El).className)).toEqual(['dialogue-plate', 'dialogue-line']);
});

test("the unnamed character's plate has no job: their actor's old one would give away who plays them", () => {
  const { p, find } = panel();
  p.open('Unnamed', unnamedTalk('bram'), false);
  const plate = find('dialogue-lines')[0].kids[0] as El;
  expect(plate.kids.map((k) => [(k as El).className, (k as El).text])).toEqual([['dialogue-name', 'Unnamed']]);
  // Their actor's own talk, by their own name, keeps it.
  p.open('Bram', { ...unnamedTalk('bram'), node: 'intro' }, false);
  expect((find('dialogue-lines')[0].kids[0] as El).kids.map((k) => (k as El).text)).toEqual(['Bram', 'Woodcutter']);
});

test('Walk away is always shown: "X Walk away" on a desktop, the × close control in touch mode', () => {
  const { p, find } = panel();
  const ways = () => [...find('dialogue-foot'), ...find('dialogue-close')].filter((e) => e.shown).map((e) => [e.className, e.text]);
  p.open('Rook', VIEW, false);
  expect(ways()).toEqual([['dialogue-foot', 'X Walk away']]);
  expect(find('dialogue-key').map((e) => e.text)).toEqual(['X']);
  p.open('Rook', VIEW, true);
  expect(ways()).toEqual([['dialogue-close', '×']]);
  p.open('Rook', VIEW, false); // the next talk on a desktop
  expect(ways()).toEqual([['dialogue-foot', 'X Walk away']]);
});

test('on a desktop a reply leads with its key in a cap of its own, then its text', () => {
  const { p, find } = panel();
  p.open('Rook', VIEW, false);
  expect(find('dialogue-reply-key').map((e) => e.text)).toEqual(['1', '2']);
  expect(find('dialogue-reply-text').map((e) => e.text.trim())).toEqual(['Where am I?', 'Later.']);
  p.open('Rook', VIEW, true);
  expect(find('dialogue-reply-key')).toHaveLength(0);
});

test('lines that run on below the box are faded at its foot until they are scrolled to their end', () => {
  // The beta's play-test (2026-12-02): Pell's first talk at 568x320 showed cut through a line, with no sign of more.
  const { p, find } = panel();
  const [lines] = find('dialogue-lines');
  const more = () => lines.className.split(' ').includes('dialogue-more');
  Object.assign(lines, { scrollHeight: 120, clientHeight: 80 });
  p.open('Pell', VIEW, false);
  expect(more()).toBe(true);
  lines.scrollTop = 40;
  lines.dispatchEvent(new Event('scroll'));
  expect(more()).toBe(false);
  // The next node opens at its top again, and a node that fits has no fade.
  lines.scrollHeight = 80;
  p.open('Pell', VIEW, false);
  expect(lines.scrollTop).toBe(0);
  expect(more()).toBe(false);
});
