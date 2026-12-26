import { expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { dropFromRoster, fillUnnamed, newRoster, rosterOf } from '../../src/people/roster';
import { newPeople, setFlag } from '../../src/people/state';
import { absOf, appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { dutyBoardView, type DutyBoardView } from '../../src/story/dutyBoard';
import { nightSixView } from '../../src/story/nightSix';
import { DutyBoardPanel, TICK } from '../../src/ui/dutyBoard';
import { npcDef } from '../../src/people/cast';
import { STYLES, cssDepth } from './css';

// Beta stage 04 (cast), task 11: the duty board's panel on just enough of a DOM to drive it (Node has none).

class El {
  className = '';
  textContent = '';
  hidden = false;
  disabled = false;
  type = '';
  kids: El[] = [];
  parent: El | null = null;
  readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, ((e: { key?: string; stopPropagation(): void; preventDefault(): void }) => void)[]>();
  constructor(readonly ownerDocument: Doc, readonly tag = 'div') {}
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
  }
  replaceChildren(...cs: El[]): void {
    this.kids = [];
    this.append(...cs);
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  addEventListener(type: string, fn: (e: { key?: string; stopPropagation(): void; preventDefault(): void }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  click(): void {
    if (this.disabled) return; // a disabled button takes no click
    let stopped = false;
    const e = { stopPropagation: () => void (stopped = true), preventDefault: () => {} };
    for (let at: El | null = this; at && !stopped; at = at.parent) for (const fn of at.listeners.get('click') ?? []) fn(e);
  }
  key(key: string): void {
    for (const fn of this.listeners.get('keydown') ?? []) fn({ key, stopPropagation: () => {}, preventDefault: () => {} });
  }
  focus(): void {
    this.ownerDocument.activeElement = this;
  }
  all(): El[] {
    return [this, ...this.kids.flatMap((k) => k.all())];
  }
  shown(): string[] {
    if (this.hidden) return [];
    return [...(this.textContent ? [this.textContent] : []), ...this.kids.flatMap((k) => k.shown())];
  }
  has(cls: string): boolean {
    return this.className.split(' ').includes(cls);
  }
  find(cls: string): El[] {
    return this.all().filter((e) => e.has(cls));
  }
}

interface Doc {
  activeElement: El | null;
  createElement(tag: string): El;
}

function built(): { panel: DutyBoardPanel; root: El; doc: Doc } {
  const doc: Doc = { activeElement: null, createElement: (tag) => new El(doc, tag) };
  const root = new El(doc);
  return { panel: new DutyBoardPanel(root as unknown as HTMLElement), root, doc };
}

const nameOf = (id: NpcId): string => npcDef(id).name;

/** The board of a run on `day` at `t` of its daylight, with `edit` done to its people and log first. */
function view(day: number, edit: (p: ReturnType<typeof newPeople>, d: ReturnType<typeof newDev>) => void = () => {}, t = 100): DutyBoardView {
  const people = newPeople(), dev = newDev();
  setFlag(people, 'came.tove', 2);
  edit(people, dev);
  return dutyBoardView({ dev, people, day, now: absOf(day, t), today: 'Today: Farming with Sol.', tonight: 'Night 3: zone C moves.', nameOf });
}

test('it opens on Today, under the heading, with the four tags; Close takes the focus, and closes once', () => {
  const { panel, root, doc } = built();
  let closed = 0;
  panel.onClose = () => void closed++;
  panel.open(view(1), 'Day 1 · gates close in 7:20');
  const board = root.find('duty-board')[0];
  expect(board.hidden).toBe(false);
  expect(panel.tab).toBe('today');
  expect(board.find('duty-tab').map((t) => t.textContent)).toEqual(['Today', 'Patch notes', 'Roster', 'Message']);
  expect(board.find('duty-tab').map((t) => t.attrs.get('aria-selected'))).toEqual(['true', 'false', 'false', 'false']);
  expect(doc.activeElement?.has('mission-board-close')).toBe(true);
  const text = board.shown();
  expect(text).toContain('Day 1 · gates close in 7:20');
  expect(text).toContain('TODO · day 1');
  expect(text).toContain('Say hello to Rook, Kit and Dace. (dialogue test)');
  expect(text).toContain('Today: Farming with Sol.');
  expect(board.find('duty-scrap').map((e) => e.textContent)).toEqual(['Box code: MICO']); // beta stage 10: the box's code, as the board has it
  board.find('mission-board-close')[0].click();
  expect([panel.isOpen, closed]).toEqual([false, 1]);
});

test('Today: a line done shows the dev\'s tick from the next lunch; once they know, their note instead', () => {
  const { panel, root } = built();
  panel.open(view(2, (_, d) => appendEntry(d, entryAt(d, { day: 1, phase: 'day', t: 5 }, 'todo', 'todo.1.a'))), 'h');
  expect(root.find('duty-progress').map((l) => l.textContent)).toContain('Done');
  expect(root.find('duty-todo-line').filter((l) => l.has('ticked')).length).toBe(0); // day 2 before its lunch
  panel.open(view(2, (_, d) => appendEntry(d, entryAt(d, { day: 1, phase: 'day', t: 5 }, 'todo', 'todo.1.a')), 400), 'h');
  const ticked = root.find('duty-todo-line').filter((l) => l.has('ticked'));
  expect(ticked.map((l) => l.shown())).toEqual([[TICK, 'Say hello to Rook, Kit and Dace. (dialogue test)']]);
  const knows = view(3, (_, d) => {
    for (let i = 0; i < 8; i++) appendEntry(d, entryAt(d, { day: 3, phase: 'day', t: 5 + i }, 'callright', `h${i}`));
  });
  panel.update(knows);
  expect(root.find('duty-dev-note')[0].textContent).toBe("If there's really someone there: you don't have to do these.");
  expect(root.find('duty-todo')).toEqual([]);
});

test('the arrow keys move between the tags; Patch notes lists the slips newest first, the player\'s lines marked', () => {
  const { panel, root } = built();
  const v = view(4, (_, d) => {
    d.notes.push({ day: 2, build: 1, lines: [{ id: 'patch.empty', text: 'No changes.', mine: false }] });
    d.notes.push({ day: 3, build: 1, lines: [{ id: 'patch.cut', text: 'REMOVED  Kit. (0 interactions, 2 days)', mine: true, rule: 'P5' }] });
  });
  panel.open(v, 'h');
  root.find('duty-tabs')[0].key('ArrowRight');
  expect(panel.tab).toBe('notes');
  expect(root.find('duty-slip-head').map((h) => h.textContent)).toEqual(['Patch 0.3.1', 'Patch 0.2.1', 'Patch 0.0.1']); // the old slip last (beta 15a)
  expect(root.find('duty-slip-line').filter((l) => l.has('mine')).map((l) => l.textContent)).toEqual(['REMOVED  Kit. (0 interactions, 2 days)']);
  root.find('duty-tabs')[0].key('ArrowLeft');
  root.find('duty-tabs')[0].key('ArrowLeft');
  expect(panel.tab).toBe('message');
});

test('Roster: ten cards in slot order; the unnamed grey, a cut stamped, Tove dashed until she comes, the reserves on their strip', () => {
  const { panel, root } = built();
  panel.open(view(4, (p) => {
    dropFromRoster(p, 'kit', 3, 'rule', 1);
    fillUnnamed(rosterOf(p), 4);
    rosterOf(p).reserves.push('juno');
  }), 'h', 'roster');
  const cards = root.find('duty-card');
  expect(cards).toHaveLength(10);
  expect(cards[3].has('unnamed')).toBe(true);
  expect(cards[3].shown()).toEqual(['Unnamed', 'CUT · day 3']);
  expect(cards[0].shown()[0]).toBe('Rook');
  expect(root.find('duty-reserves')[0].shown()).toEqual(['Waiting', 'Juno']);
  expect(root.find('cuttable')).toEqual([]); // not a day for cutting
  const early = built();
  early.panel.open(dutyBoardView({ dev: newDev(), people: newPeople(), day: 1, now: absOf(1, 100), today: null, tonight: null, nameOf }), 'h', 'roster');
  expect(early.root.find('duty-card')[9].has('pending')).toBe(true);
});

test('Roster on day 6: pick a card, then Cut or Don\'t', () => {
  const { panel, root } = built();
  const cut: NpcId[] = [];
  let donts = 0;
  panel.onCut = (id) => void cut.push(id);
  panel.onDont = () => void donts++;
  panel.open(view(6), 'h', 'roster');
  expect(root.find('duty-pick-hint')[0].textContent).toBe('Pick a card to cut.');
  root.find('cuttable')[2].click(); // Pell
  expect(root.find('duty-confirm-text')[0].textContent).toBe('Cut Pell? They go to _cut/.');
  root.find('duty-confirm-dont')[0].click();
  expect([donts, cut, root.find('duty-confirm')]).toEqual([1, [], []]);
  root.find('cuttable')[2].click();
  root.find('duty-confirm-cut')[0].click();
  expect(cut).toEqual(['pell']);
});

test('Roster full with someone waiting: Cut… picks a card, Wait sends them to the reserves', () => {
  const { panel, root } = built();
  let waits = 0;
  panel.onWait = () => void waits++;
  panel.open(view(4, (p) => void (rosterOf(p).waiting = 'juno')), 'h', 'roster');
  expect(root.find('duty-roster-full-text')[0].textContent).toBe('Roster full. Cut someone, or wait.');
  expect(root.find('cuttable')).toEqual([]);
  root.find('duty-wait')[0].click();
  expect(waits).toBe(1);
  root.find('duty-cut-start')[0].click();
  expect(root.find('cuttable').length).toBeGreaterThan(0);
});

test('Message: five slips, one a day; the reply under it from dusk', () => {
  const { panel, root } = built();
  const left: string[] = [];
  panel.onMessage = (id) => void left.push(id);
  panel.open(view(2), 'h', 'message');
  const slips = root.find('duty-msg-pick');
  expect(slips.map((s) => s.textContent)).toEqual(["I'm human.", 'Let me out.', 'Who are you?', 'Why are there walls?', 'Thank you.']);
  expect(root.find('duty-msg-risk').map(b => b.attrs.get('data-msg'))).toEqual(['human', 'out']);
  expect(root.find('duty-msg-warning')).toHaveLength(1);
  slips[2].click();
  expect(left).toEqual(['who']);
  const after = view(2, (_, d) => appendEntry(d, entryAt(d, { day: 2, phase: 'day', t: 50 }, 'message', 'who', 'b')), 700);
  panel.update(after);
  expect(root.find('duty-msg-warning')).toHaveLength(0);
  expect(root.find('duty-msg-pick').every((s) => s.disabled)).toBe(true);
  expect(root.find('duty-reply')[0].textContent).toBe('Who wrote this? Debug message?');
});

test("night 6's question takes the board's place: a greyed choice can't be picked; select, then Pin it", () => {
  const { panel, root } = built();
  const picks: string[] = [];
  panel.onPick = (c) => void picks.push(c);
  const r = newRoster();
  r.cuts.push({ id: 'kit', day: 3, how: 'rule' });
  panel.open({ ...view(6), question: nightSixView(r, { nameOf }) }, 'h');
  expect(root.find('duty-tabs')[0].hidden).toBe(true);
  expect(root.find('duty-q-intro')[0].textContent).toBe("No build tonight. I know you're not a bot.");
  expect(root.find('duty-q-reason')[0].textContent).toBe("Kit got cut on day 3. The roster can't take everyone back.");
  const [all, coop] = root.find('duty-q-choice');
  all.click();
  root.find('duty-q-pin')[0].click();
  expect(picks).toEqual([]); // greyed, and nothing selected
  coop.click();
  expect(root.find('duty-q-choice')[1].has('on')).toBe(true);
  root.find('duty-q-pin')[0].click();
  expect(picks).toEqual(['coop']);
});

test('night six: the last arrival can join reserves without forfeiting the choice', () => {
  const { panel, root } = built();
  const v = view(6);
  v.roster.waiting = 'Arlo';
  v.question = nightSixView(newRoster(), { nameOf });
  let waited = false;
  panel.onWait = () => { waited = true; };
  panel.open(v, 'h');
  expect(root.shown().join(' ')).toContain('Arlo');
  root.find('duty-wait')[0].click();
  expect(waited).toBe(true);
  expect(root.find('duty-q-choice')).toHaveLength(4);
});

test("the message tab reads at 4.5:1 or better in every state: a message, a risky one, hovered, one that can't be left, the warning", () => {
  const { depth } = cssDepth(STYLES), sheet = STYLES.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));
  /** Property `prop` of the last top-level rule for exactly `selector` that sets it. */
  const decl = (selector: string, prop: string): string | undefined => {
    let out: string | undefined;
    for (const m of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (depth[m.index + m[1].length] !== 0 || !m[1].split(',').some((x) => x.trim() === selector)) continue;
      out = new RegExp(`(?:^|[;\\s])${prop}: ([^;]+);`).exec(m[2])?.[1] ?? out;
    }
    return out;
  };
  type Rgb = number[];
  const rgb = (v: string): Rgb => {
    const hex = /^var\((--[\w-]+)\)$/.exec(v) ? new RegExp(`${v.slice(4, -1)}: (#[0-9a-f]{6});`).exec(STYLES)![1] : v;
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  };
  const light = (c: Rgb): number => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: Rgb, b: Rgb): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  const under = (c: Rgb, back: Rgb, a: number): Rgb => c.map((v, i) => v * a + back[i] * (1 - a));

  const cork = rgb(decl('.duty-board-body', 'background')!);
  const ink = rgb(decl('.duty-msg-pick', 'color') ?? decl('.duty-button', 'color')!), risky = rgb(decl('.duty-msg-risk', 'color') ?? decl('.duty-button', 'color')!);
  const button = rgb(decl('.duty-button', 'background')!), hover = rgb(decl('.duty-button:hover:not(:disabled)', 'background')!);
  const dim = Number(decl('.duty-msg-pick:disabled', 'opacity') ?? decl('.duty-button:disabled', 'opacity'));
  const states = {
    message: ratio(ink, button), hovered: ratio(ink, hover), risky: ratio(risky, button), 'risky, hovered': ratio(risky, hover),
    disabled: ratio(under(ink, cork, dim), under(button, cork, dim)),
    warning: ratio(rgb(decl('.duty-msg-warning', 'color')!), rgb(decl('.duty-msg-warning', 'background') ?? decl('.duty-board-body', 'background')!)),
  };
  for (const [state, r] of Object.entries(states)) expect(r, state).toBeGreaterThanOrEqual(4.5);
});
