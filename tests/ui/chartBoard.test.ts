import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { buildLayout } from '../../src/core/layout';
import { lockLabel } from '../../src/core/schedule';
import { SECTORS } from '../../src/core/sectors';
import { lockChanges } from '../../src/core/timeline';
import { boardKeys, livingRows, walkedOffBoard } from '../../src/game/gameUi';
import type { InputFrame } from '../../src/game/input';
import { boardView, type BoardView } from '../../src/people/board';
import { killNpc } from '../../src/people/lives';
import { movedLastNight, rotaFor, type Rota, type RotaEntry } from '../../src/people/rota';
import { dutyBoardWords } from '../../src/people/dutyBoard';
import { CHART_BOARD } from '../../src/people/runnerPlaces';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { BOARD_TAP_SLOP, ChartBoardPanel, boardLines, boardLockNames, boardLocks } from '../../src/ui/chartBoard';
import { schedulePane } from '../../src/ui/journal';
import { peopleRows } from '../../src/ui/peopleTab';

// The Chart House board's lines (C11), as the board's panel and the journal's Schedule tab both show them.

const W = buildLayout(2);
const tp = (day: number, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day, phase, t: 1 });
/** A zone's SECTORS index from its letter. */
const z = (letter: string): number => SECTORS.findIndex((s) => s.letter === letter);
const zones = (letters: string): number[] => [...letters].map(z);
/** Three of the world's border passages that share no name, the edges a night may lock, and their names on the board. */
const named = new Set<string>();
const [e1, e2, e3] = W.passages
  .map((p) => p.edge)
  .filter((e) => !named.has(lockLabel(W, e)) && named.add(lockLabel(W, e)))
  .slice(0, 3);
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
  // Night 8 locks e3 anew, keeps e2 locked and lets e1 go.
  forecast: [{ night: 8, zones: zones('AC'), locks: [e2, e3], unlocks: [e1], vaults: [0] }],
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
    'Wayfinders today: you in zone B, Mara in A, Ivo in C, Cass in D, Oren in F. Zone E goes unrun.',
    'Charted at dusk on day 6: zones A, C, D and F.',
    `Night 8: zones A and C move. Locks: ${L3}. Still locked: ${L2}. Unlocks: ${L1}.`,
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
    'Wayfinders today: you and Mara in zone A, Ivo in C, Cass in D, Oren in F. Zones B and E go unrun.',
    'Night 8: zones B and E move. No new locks.',
  ]);
  // With no player on the rota the line drops "you".
  const npcsOnly = { ...BOARD, rota: rota(7, RUNNERS.slice(1), 'BE') };
  expect(boardLines(npcsOnly, tp(7), W)).toContain('Wayfinders today: Mara in zone A, Ivo in C, Cass in D, Oren in F. Zones B and E go unrun.');
});

/** The names a line lists after its `prefix`, or null when no line starts so. */
const listed = (lines: readonly string[], prefix: string): string[] | null => {
  const line = lines.find((l) => l.startsWith(prefix));
  return line === undefined ? null : line.slice(prefix.length).replace(/\.$/, '').split('; ');
};

test("a lock held across nightfall reads under 'Still locked', not under 'Locks', and the map crosses only new ones (P3-X25)", () => {
  // e2 is locked now and stays locked; e1 is new at nightfall; e3 is let go.
  const held: BoardView = { ...BOARD, next: { ...BOARD.next, locks: [e1, e2], unlocks: [e3] }, lockedNow: [e2, e3], forecast: [] };
  expect(boardLines(held, tp(7), W).slice(1, 5)).toEqual([
    `Locks at nightfall: ${L1}.`,
    `Still locked at nightfall: ${L2}.`,
    `Unlocks at nightfall: ${L3}.`,
    `Locked now: ${L2}; ${L3}.`,
  ]);
  const allHeld: BoardView = { ...held, next: { ...held.next, locks: [e2], unlocks: [e3] } };
  expect(boardLines(allHeld, tp(7), W).slice(1, 3)).toEqual(['No new locks.', `Still locked at nightfall: ${L2}.`]);
  expect(boardLocks(held)).toEqual({ now: [e2, e3], coming: [e1] });
  expect(boardLocks(held)).toBe(boardLocks(held)); // made once per board
  expect(boardLocks(allHeld).coming).toEqual([]);

  // On a generated world: a night that keeps one of the night before's locks, read the day before (in the forecast)
  // and on its own day (the coming night).
  const n = Array.from({ length: 30 }, (_, i) => i + 2).find((night) => lockChanges(W, night).held.length > 0)!;
  expect(n).toBeDefined();
  const { rising, held: kept } = lockChanges(W, n);
  const names = (v: BoardView, edges: readonly number[]) => edges.map((e) => boardLockNames(v, W).get(e));
  const today = boardView(W, tp(n), rotaOn(n), 0, null);
  const lines = boardLines(today, tp(n), W);
  expect(listed(lines, 'Still locked at nightfall: ')).toEqual(names(today, kept));
  expect(listed(lines, 'Locks at nightfall: ') ?? []).toEqual(names(today, rising));
  expect(boardLocks(today)).toEqual({ now: today.lockedNow, coming: rising });
  const before = boardView(W, tp(n - 1), rotaOn(n - 1), 1, null);
  const forecast = boardLines(before, tp(n - 1), W).at(-1)!;
  expect(forecast.startsWith(`Night ${n}: `)).toBe(true);
  expect(forecast).toContain(` Still locked: ${names(before, kept).join('; ')}.`);
  for (const name of names(before, kept)) expect(forecast.split(' Still locked: ')[0]).not.toContain(name);
});

/** Every passage one board names: what is locked now, and each night's locks and the ones it lets go. */
const boardEdges = (v: BoardView): number[] =>
  [...new Set([v.lockedNow, v.next.locks, v.next.unlocks, ...v.forecast.flatMap((n) => [n.locks, n.unlocks])].flat())];
/** The lock names a board's lines read, wherever they stand in a line. */
const LOCK_NAME = /the [A-F]–[A-F] passage (?:by|north of|east of|south of|west of) the [a-z ]+?(?:, \S+ from the (?:north|west))?(?=[;.])/g;
const namesRead = (lines: readonly string[]): string[] => lines.flatMap((l) => l.match(LOCK_NAME) ?? []);
/** The seed whose board, before P3-X26, named a passage it locked and one it let go alike. */
const ROUND_ONE_SEED = 2026807346;
/** The deepest forecast the map reads ahead: the board at stage 2 and after. */
const FORECAST = Math.max(CONFIG.MAP.forecast.pell, CONFIG.MAP.forecast.rescue);

test('one board never gives two passages one name, and leaves alone a name nothing else on it shares (P3-X26)', () => {
  let toldApart = 0;
  for (const seed of [1, 2, 3, ROUND_ONE_SEED]) {
    const world = buildLayout(seed);
    for (let day = 1; day <= 24; day++) {
      for (const phase of ['day', 'night'] as const) {
        const at = tp(day, phase);
        const v = boardView(world, at, rota(day, RUNNERS, 'E'), FORECAST, null);
        const lines = boardLines(v, at, world);
        const edges = boardEdges(v);
        const names = boardLockNames(v, world);
        // As many names read as passages named: none shared, and each passage named alike in every line.
        expect(new Set(namesRead(lines)), `seed ${seed} day ${day} ${phase}`).toEqual(new Set(names.values()));
        expect(new Set(names.values()).size).toBe(edges.length);
        expect(listed(lines, 'Locked now: ') ?? []).toEqual(v.lockedNow.map((e) => names.get(e)));
        for (const e of edges) {
          const base = lockLabel(world, e);
          if (edges.some((f) => f !== e && lockLabel(world, f) === base)) {
            expect(names.get(e)).not.toBe(base);
            toldApart++;
          } else expect(names.get(e)).toBe(base);
        }
      }
    }
  }
  expect(toldApart).toBeGreaterThan(0); // the tie-break was needed somewhere
});

test('the round-1 case: a passage a nightfall locks and one it lets go, alike by their landmark, read two names (P3-X26)', () => {
  const world = buildLayout(ROUND_ONE_SEED);
  let seen = 0;
  for (let day = 1; day <= 40; day++) {
    const v = boardView(world, tp(day), rota(day, RUNNERS, 'E'), 0, null);
    const fresh = v.next.locks.filter((e) => !v.lockedNow.includes(e));
    for (const a of fresh) {
      for (const b of v.next.unlocks.filter((f) => lockLabel(world, f) === lockLabel(world, a))) {
        const names = boardLockNames(v, world);
        expect(names.get(a)).not.toBe(names.get(b));
        const lines = boardLines(v, tp(day), world);
        expect(listed(lines, 'Locks at nightfall: ')).toContain(names.get(a));
        expect(listed(lines, 'Unlocks at nightfall: ')).toContain(names.get(b));
        expect(listed(lines, 'Unlocks at nightfall: ')).not.toContain(names.get(a));
        seen++;
      }
    }
  }
  expect(seen).toBeGreaterThan(0);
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
  // The lines before are the same, but for any names the forecast's passages make the board tell apart (P3-X26).
  const short = (l: string) =>
    l.replace(/ passage (?:north|east|south|west) of the ([a-z ]+?)(?:, \S+ from the (?:north|west))?(?=[;.])/g, ' passage by the $1');
  expect(three.slice(0, none.length).map(short)).toEqual(none.map(short));
  expect(three.slice(none.length).map((l) => l.match(/^Night \d+: /)?.[0])).toEqual(['Night 10: ', 'Night 11: ', 'Night 12: ']);
  expect(nightLines(three)).toHaveLength(4);
});

test("two unrun zones read 'Zones C and E go unrun.'", () => {
  const two = { ...BOARD, rota: rota(7, [['player', 'B'], ['mara', 'A'], ['cass', 'D'], ['oren', 'F']], 'CE') };
  expect(boardLines(two, tp(7), W)).toContain('Wayfinders today: you in zone B, Mara in A, Cass in D, Oren in F. Zones C and E go unrun.');
  // A day's rota: you and the three wayfinders (Mara is the healer now) run four zones, and the line names the two left.
  const r = rotaOn(9);
  expect(r.unrun).toHaveLength(2);
  const line = boardLines(boardView(W, tp(9), r, 0, null), tp(9), W).find((l) => l.startsWith('Wayfinders today: '))!;
  expect(line).not.toMatch(/Mara/);
  expect(line.endsWith(` Zones ${SECTORS[r.unrun[0]].letter} and ${SECTORS[r.unrun[1]].letter} go unrun.`)).toBe(true);
  // A runner lost: the day's rota leaves three unrun, and the lost one is not named.
  const lost = rotaOn(9, (id) => id !== 'ivo');
  expect(lost.unrun).toHaveLength(3);
  expect(boardLines(boardView(W, tp(9), lost, 0, null), tp(9), W).find((l) => l.startsWith('Wayfinders today: '))).not.toMatch(/Ivo/);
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

/** A frame with no keys down but `keys`. */
const frame = (keys: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false,
  journal: false, pause: false, pen: false, ...keys,
});

test("the board's keys: E or Esc puts an open board away, and the E goes no further", () => {
  const board = { isOpen: true, close() { this.isOpen = false; } };
  const e = frame({ interact: true });
  boardKeys(board, e);
  expect([board.isOpen, e.interact]).toEqual([false, false]);
  board.isOpen = true;
  const esc = frame({ pause: true });
  boardKeys(board, esc);
  expect([board.isOpen, esc.pause]).toEqual([false, true]); // Esc still pauses
  // A move, a look or the journal key leave it up; a shut board lets E through to whatever is in reach.
  board.isOpen = true;
  for (const keys of [{ forward: 1 }, { lookDX: 4 }, { journal: true }]) boardKeys(board, frame(keys));
  expect(board.isOpen).toBe(true);
  board.isOpen = false;
  const use = frame({ interact: true });
  boardKeys(board, use);
  expect(use.interact).toBe(true);
});

test('the board is put away once the player is more than its reach and a metre off', () => {
  const edge = CONFIG.MAP.boardReach + 1;
  for (const a of [0, 1, 2, 3, 4, 5].map((i) => (i * Math.PI) / 3)) {
    const at = (d: number) => walkedOffBoard(CHART_BOARD.x + d * Math.cos(a), CHART_BOARD.z + d * Math.sin(a));
    expect(at(0)).toBe(false);
    expect(at(CONFIG.MAP.boardReach)).toBe(false);
    expect(at(edge - 0.01)).toBe(false);
    expect(at(edge + 0.01)).toBe(true);
  }
});

test("the Schedule tab: locked with the map before the test, a line while there is no board, else the board's lines", () => {
  expect(schedulePane(0, BOARD, tp(7), W)).toEqual({ kind: 'locked', line: 'No map yet. Pell keeps the only one, at the Chart House.' });
  expect(schedulePane(0, null, tp(7), W).kind).toBe('locked');
  for (const stage of [1, 2, 3] as const) {
    expect(schedulePane(stage, null, tp(7), W)).toEqual({ kind: 'noBoard', line: 'Nothing from the Chart House board yet.' });
    expect(schedulePane(stage, BOARD, tp(7), W)).toEqual({ kind: 'board', lines: boardLines(BOARD, tp(7), W) });
  }
});

/** The parts of a pointer event the panel reads. */
interface PointerLike {
  preventDefault(): void;
  pointerId: number;
  clientX: number;
  clientY: number;
}
const pointer = (x: number, y: number, pointerId = 1): PointerLike => ({ preventDefault: () => {}, pointerId, clientX: x, clientY: y });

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
  readonly on: Record<string, (e: PointerLike) => void> = {};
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
  addEventListener(type: string, fn: (e: PointerLike) => void): void {
    this.on[type] = fn;
  }
  /** Every text below this element, in document order. */
  texts(): string[] {
    return [...(this.textContent ? [this.textContent] : []), ...this.kids.flatMap((k) => k.texts())];
  }
}

test('the board panel shows the lines it is opened on', () => {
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
});

test("the duty board's panel shows its papers; the Chart House board after it shows only its own", () => {
  const doc: { createElement(): El } = { createElement: () => new El(doc) };
  const parent = new El(doc);
  const panel = new ChartBoardPanel(parent as unknown as HTMLElement);
  const root = parent.kids[0];
  panel.openDuty(dutyBoardWords(7, ['After the 21:00 build, walk into the sealed zone.'], ['Rook', 'Unnamed']));
  expect(panel.isOpen).toBe(true);
  expect(root.className).toContain('duty-board');
  expect(root.texts()).toEqual(
    expect.arrayContaining(['The duty board', 'Day 7.', 'After the 21:00 build, walk into the sealed zone.', 'Roster', 'Unnamed', '— Rook']),
  );
  panel.open(['No new locks.']);
  expect(root.texts()).toContain('The Chart House board');
  expect(root.texts()).not.toContain('The duty board');
  expect(root.texts()).not.toContain('Day 7.');
  expect(root.className).not.toContain('duty-board');
  expect(root.className).toContain('chart-board');
});

/** A panel opened on one line, and its sheet (the element that takes the pointer). */
function openedPanel(): { panel: ChartBoardPanel; sheet: El } {
  const doc: { createElement(): El } = { createElement: () => new El(doc) };
  const parent = new El(doc);
  const panel = new ChartBoardPanel(parent as unknown as HTMLElement);
  panel.open(['No new locks.']);
  return { panel, sheet: parent.kids[0].kids.find((k) => k.on.pointerdown)! };
}

test('a still tap on the sheet puts it away, on the release', () => {
  const { panel, sheet } = openedPanel();
  sheet.on.pointerdown(pointer(100, 100));
  expect(panel.isOpen).toBe(true); // not yet: the press may be a scroll's start
  sheet.on.pointerup(pointer(103, 98)); // a finger's small wobble is still a tap
  expect(panel.isOpen).toBe(false);
});

test('a drag on the sheet (a scroll or a thumb drag) never closes it', () => {
  const { panel, sheet } = openedPanel();
  sheet.on.pointerdown(pointer(100, 100));
  sheet.on.pointerup(pointer(100, 100 + BOARD_TAP_SLOP + 30)); // scrolled down
  expect(panel.isOpen).toBe(true);
  sheet.on.pointerdown(pointer(100, 100));
  sheet.on.pointercancel(pointer(100, 140)); // the browser took the finger over to scroll
  sheet.on.pointerup(pointer(100, 100)); // and a release after that is no tap
  expect(panel.isOpen).toBe(true);
  sheet.on.pointerup(pointer(100, 100)); // a release with no press of its own
  expect(panel.isOpen).toBe(true);
  sheet.on.pointerdown(pointer(100, 100, 1));
  sheet.on.pointerup(pointer(100, 100, 2)); // another finger's release
  expect(panel.isOpen).toBe(true);
});
