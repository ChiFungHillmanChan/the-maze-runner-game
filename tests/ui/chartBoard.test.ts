import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { buildLayout } from '../../src/core/layout';
import { lockLabel } from '../../src/core/schedule';
import { SECTORS } from '../../src/core/sectors';
import { livingRows } from '../../src/game/gameUi';
import { boardView, type BoardView } from '../../src/people/board';
import { killNpc } from '../../src/people/lives';
import { movedLastNight, rotaFor, type Rota, type RotaEntry } from '../../src/people/rota';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { ChartBoardPanel, boardLines } from '../../src/ui/chartBoard';
import { peopleRows } from '../../src/ui/peopleTab';

// The Chart House board's lines (C11), as the board's panel and the journal's Schedule tab both show them.

const W = buildLayout(2);
const tp = (day: number, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day, phase, t: 1 });
/** A zone's SECTORS index from its letter. */
const z = (letter: string): number => SECTORS.findIndex((s) => s.letter === letter);
const zones = (letters: string): number[] => [...letters].map(z);
/** Three of the world's border passages, the edges a night may lock, and their names on the board. */
const [e1, e2, e3] = W.passages.map((p) => p.edge);
const [L1, L2, L3] = [e1, e2, e3].map((e) => lockLabel(W, e));

const rota = (day: number, entries: [RotaEntry['who'], string][], unrun: string): Rota => ({
  day,
  entries: entries.map(([who, letter]) => ({ who, zone: z(letter) })),
  unrun: zones(unrun),
});
const RUNNERS: [RotaEntry['who'], string][] = [['player', 'B'], ['mara', 'A'], ['ivo', 'C'], ['cass', 'D'], ['oren', 'F']];

/** Night 7's board as day 7 reads it, built by hand. */
const BOARD: BoardView = {
  next: { night: 7, zones: zones('BDF'), locks: [e1, e2], unlocks: [e3], vaults: [] },
  lockedNow: [e3],
  forecast: [{ night: 8, zones: zones('AC'), locks: [e2], unlocks: [e1], vaults: [0] }],
  vaults: [
    { vault: 0, zone: z('C'), nights: [8, 10] },
    { vault: 1, zone: z('E'), nights: [9, 12] },
  ],
  rota: rota(7, RUNNERS, 'E'),
  charted: { day: 6, zones: zones('ACDF') },
};

const rotaOn = (day: number, alive: (id: string) => boolean = () => true) =>
  rotaFor(W.seed, day, movedLastNight(W, day), 'runs', alive);
const nightLines = (lines: readonly string[]) => lines.filter((l) => /^Night \d+/.test(l));

test("the board's lines read as pinned", () => {
  expect(boardLines(BOARD, tp(7), W)).toEqual([
    'Night 7 (tonight): zones B, D and F move.',
    `Locks at nightfall: ${L1}; ${L2}.`,
    `Unlocks at nightfall: ${L3}.`,
    `Locked now: ${L3}.`,
    "Vaults: zone C's opens on nights 8 and 10; zone E's on nights 9 and 12.",
    'Runners today: you in zone B, Mara in A, Ivo in C, Cass in D, Oren in F. Zone E goes unrun.',
    'Charted at dusk on day 6: zones A, C, D and F.',
    `Night 8: zones A and C move. Locks: ${L2}. Unlocks: ${L1}.`,
  ]);
  // "(tonight)" by day and at dusk of the night's own day only: from nightfall the coming night is the next day's.
  expect(boardLines(BOARD, tp(7, 'dusk'), W)[0]).toBe('Night 7 (tonight): zones B, D and F move.');
  expect(boardLines(BOARD, tp(6, 'night'), W)[0]).toBe('Night 7: zones B, D and F move.');
  expect(boardLines(BOARD, tp(6, 'dawn'), W)[0]).toBe('Night 7: zones B, D and F move.');
});

test('a night with nothing to lock, let go or stand locked reads so, and the gaps read as ruled (P3-PF16)', () => {
  const quiet: BoardView = {
    ...BOARD,
    next: { night: 7, zones: zones('BD'), locks: [], unlocks: [], vaults: [] },
    lockedNow: [],
    forecast: [{ night: 8, zones: zones('BE'), locks: [], unlocks: [], vaults: [] }],
    vaults: [{ vault: 0, zone: z('C'), nights: [8, 10] }],
    // A 'first' day: the player and Mara run zone A together.
    rota: rota(7, [['player', 'A'], ['mara', 'A'], ['ivo', 'C'], ['cass', 'D'], ['oren', 'F']], 'BE'),
    charted: null,
  };
  expect(boardLines(quiet, tp(7), W)).toEqual([
    'Night 7 (tonight): zones B and D move.',
    'No new locks.',
    'Nothing is locked now.',
    "Vaults: zone C's opens on nights 8 and 10.",
    'Runners today: you and Mara in zone A, Ivo in C, Cass in D, Oren in F. Zones B and E go unrun.',
    'Night 8: zones B and E move. No new locks.',
  ]);
  // With no player on the rota the line drops "you".
  const npcsOnly = { ...BOARD, rota: rota(7, RUNNERS.slice(1), 'BE') };
  expect(boardLines(npcsOnly, tp(7), W)).toContain('Runners today: Mara in zone A, Ivo in C, Cass in D, Oren in F. Zones B and E go unrun.');
});

test('at stage 1 the board names the coming night only', () => {
  // Review Focus 5: no forecast before stage 2, so one night's line, and it is the coming one.
  for (const [day, phase, next] of [[8, 'day', 8], [8, 'dusk', 8], [8, 'night', 9], [8, 'dawn', 9]] as const) {
    const lines = boardLines(boardView(W, tp(day, phase), rotaOn(day), 0, null), tp(day, phase), W);
    expect(nightLines(lines), `${phase}`).toHaveLength(1);
    expect(lines[0].startsWith(next === day ? `Night ${next} (tonight): ` : `Night ${next}: `), `${phase}`).toBe(true);
    expect(lines.some((l) => l.startsWith('Charted'))).toBe(false); // no chart given, no Charted line
  }
});

test('a forecast adds one line per night after the coming one', () => {
  const at = tp(8, 'night'); // the coming night is 9
  const none = boardLines(boardView(W, at, rotaOn(8), 0, null), at, W);
  const three = boardLines(boardView(W, at, rotaOn(8), 3, null), at, W);
  expect(three.slice(0, none.length)).toEqual(none);
  expect(three.slice(none.length).map((l) => l.match(/^Night \d+: /)?.[0])).toEqual(['Night 10: ', 'Night 11: ', 'Night 12: ']);
  expect(nightLines(three)).toHaveLength(4);
});

test("two unrun zones read 'Zones C and E go unrun.'", () => {
  const two = { ...BOARD, rota: rota(7, [['player', 'B'], ['mara', 'A'], ['cass', 'D'], ['oren', 'F']], 'CE') };
  expect(boardLines(two, tp(7), W)).toContain('Runners today: you in zone B, Mara in A, Cass in D, Oren in F. Zones C and E go unrun.');
  // A runner lost: the day's rota leaves two zones unrun, and the line names both.
  const r = rotaOn(9, (id) => id !== 'ivo');
  expect(r.unrun).toHaveLength(2);
  const line = boardLines(boardView(W, tp(9), r, 0, null), tp(9), W).find((l) => l.startsWith('Runners today: '))!;
  expect(line).not.toMatch(/Ivo/);
  expect(line.endsWith(` Zones ${SECTORS[r.unrun[0]].letter} and ${SECTORS[r.unrun[1]].letter} go unrun.`)).toBe(true);
});

test('the People tab leaves out the dead', () => {
  const st = livePeople(newPeople());
  for (const id of ['bram', 'ivo', 'mara']) setFlag(st, `met.${id}`, 2);
  const rows = peopleRows(st, 5);
  expect(livingRows(rows, st).map((r) => r.id)).toEqual(['mara', 'ivo', 'bram']);
  killNpc(st, 'ivo', 4);
  expect(livingRows(rows, st).map((r) => r.id)).toEqual(['mara', 'bram']);
  expect(livingRows(peopleRows(st, 5), st)).toEqual(rows.filter((r) => r.id !== 'ivo'));
});

/** Just enough of an element for the panel (Node has no DOM): its class, text, hidden flag, children and listeners. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  kids: El[] = [];
  /** It never overflows: the first size fits. */
  readonly scrollHeight = 0;
  readonly clientHeight = 0;
  readonly style = { setProperty: () => {} };
  readonly on: Record<string, (e: { preventDefault(): void }) => void> = {};
  constructor(readonly ownerDocument: unknown) {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  replaceChildren(...cs: El[]): void {
    this.kids = cs;
  }
  addEventListener(type: string, fn: (e: { preventDefault(): void }) => void): void {
    this.on[type] = fn;
  }
  /** Every text below this element, in document order. */
  texts(): string[] {
    return [...(this.textContent ? [this.textContent] : []), ...this.kids.flatMap((k) => k.texts())];
  }
}

test('the board panel shows the lines it is opened on, and a tap on it puts it away', () => {
  const doc: { createElement(): El } = { createElement: () => new El(doc) };
  const parent = new El(doc);
  const panel = new ChartBoardPanel(parent as unknown as HTMLElement);
  const root = parent.kids[0];
  expect([panel.isOpen, root.hidden]).toEqual([false, true]);
  panel.open(['Night 7 (tonight): zones B and D move.', 'No new locks.']);
  expect([panel.isOpen, root.hidden]).toEqual([true, false]);
  expect(root.texts()).toEqual(expect.arrayContaining(['Night 7 (tonight): zones B and D move.', 'No new locks.']));
  panel.open(['Nothing is locked now.']); // opened again on new lines: only those
  expect(root.texts()).toContain('Nothing is locked now.');
  expect(root.texts()).not.toContain('No new locks.');
  panel.close();
  expect([panel.isOpen, root.hidden]).toEqual([false, true]);
  panel.open(['No new locks.']);
  const tapped = root.kids.find((k) => k.on.pointerdown)!; // the sheet
  tapped.on.pointerdown({ preventDefault: () => {} });
  expect([panel.isOpen, root.hidden]).toEqual([false, true]);
});
