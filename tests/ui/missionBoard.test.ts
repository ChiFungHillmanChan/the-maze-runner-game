import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import type { PinId } from '../../src/story/ids';
import { missionCard, type MissionBoardView, type MissionCard } from '../../src/story/missionBoard';
import { GRAPH } from '../../src/story/missions';
import { MissionBoardPanel, NOTHING_ON_BOARD, boardHeading } from '../../src/ui/missionBoard';

// The plain mission board (spec 9.8): its heading from the clock, then its panel on just enough of a DOM to drive it
// (Node has none).

test('boardHeading: the day the HUD shows, and how long until the gates close', () => {
  const at = (phase: TimePoint['phase'], t: number): string => boardHeading({ day: 12, phase, t });
  expect(at('day', 205)).toBe('Day 12 · gates close in 7:20');
  expect(at('dusk', 20)).toBe('Day 12 · gates close in 0:25');
  expect(at('dusk', 50)).toBe('Day 12 · gates closing');
  expect(at('night', 10)).toBe('Day 12 · gates shut');
  // Dawn already reads as the coming day (hudDay).
  expect(at('dawn', 3)).toBe('Day 13 · gates opening');
});

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  kids: El[] = [];
  parent: El | null = null;
  readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, ((e: { stopPropagation(): void }) => void)[]>();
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
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  addEventListener(type: string, fn: (e: { stopPropagation(): void }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  click(): void {
    let stopped = false;
    const e = { stopPropagation: () => void (stopped = true) };
    for (let at: El | null = this; at && !stopped; at = at.parent) for (const fn of at.listeners.get('click') ?? []) fn(e);
  }
  focus(): void {
    this.ownerDocument.activeElement = this;
  }
  /** Every element under this one, depth first, itself first. */
  all(): El[] {
    return [this, ...this.kids.flatMap((k) => k.all())];
  }
  /** The text that shows, depth first: hidden elements and all under them left out. */
  shown(): string[] {
    if (this.hidden) return [];
    return [...(this.textContent ? [this.textContent] : []), ...this.kids.flatMap((k) => k.shown())];
  }
  has(cls: string): boolean {
    return this.className.split(' ').includes(cls);
  }
}

interface Doc {
  activeElement: El | null;
  createElement(tag: string): El;
}

function built(): { panel: MissionBoardPanel; root: El; doc: Doc } {
  const doc: Doc = { activeElement: null, createElement: (tag) => new El(doc, tag) };
  const root = new El(doc);
  return { panel: new MissionBoardPanel(root as unknown as HTMLElement), root, doc };
}

const warning = (id: string, title: string, what: string): MissionCard => ({
  id, kind: 'warning', stars: 0, title, what, where: 'The base', when: null, who: null, reward: null, at: null,
});

const REQUEST: MissionCard = {
  id: 'code', kind: 'request', stars: 1, title: 'A rope for Juno', what: 'Bring Juno a rope from the store.', where: 'The store',
  when: null, who: 'Juno', reward: 'Trust', at: null,
};

const VIEW: MissionBoardView = {
  warnings: [warning('rest', 'Rest', 'Sleep a night in the base.'), warning('mend', 'Mend fences', 'Talk to the people you have let down.')],
  main: missionCard(GRAPH.def('rescue')),
  requests: [REQUEST],
  more: [],
  today: 'Today: Farming with Bram.',
  tonight: 'Night 4 (tonight): zone C moves. No new locks.',
  pinned: 'rescue',
};

/** Each string's place in `text`, in turn after the last: all found, in this order. */
function inOrder(text: readonly string[], wanted: readonly string[]): void {
  let from = 0;
  for (const w of wanted) {
    const at = text.findIndex((t, i) => i >= from && t.includes(w));
    expect(at, `"${w}" after index ${from} in ${JSON.stringify(text)}`).toBeGreaterThanOrEqual(from);
    from = at + 1;
  }
}

test('open shows the heading, the warnings, the main card, the request, then Today and Tonight, in that order', () => {
  const { panel, root } = built();
  expect(panel.isOpen).toBe(false);
  expect(root.kids[0].hidden).toBe(true);
  panel.open(VIEW, 'Day 4 · gates close in 7:20');
  expect(panel.isOpen).toBe(true);
  const main = VIEW.main!;
  inOrder(root.shown(), [
    'Day 4 · gates close in 7:20',
    'Rest', 'Sleep a night in the base.', 'Mend fences', 'Talk to the people you have let down.',
    '★★★', main.title, main.what, main.where, main.when!,
    'Juno', REQUEST.what, REQUEST.where, 'Trust',
    'Today', VIEW.today!,
    'Tonight', VIEW.tonight!,
  ]);
  const warnings = root.all().filter((e) => e.has('mission-card') && e.has('warning'));
  expect(warnings.map((e) => e.shown()[0])).toEqual(['Rest', 'Mend fences']);
  // Only the warnings are warnings.
  expect(root.all().filter((e) => e.has('mission-card')).length).toBe(4);
  expect(root.shown().join('\n')).not.toContain(NOTHING_ON_BOARD);
});

test("a mission with no time limit says so: the graph's cards read When: Any time (SP-11)", () => {
  const { panel, root } = built();
  const ready = missionCard(GRAPH.def('ready')), rook = missionCard(GRAPH.def('memrook'));
  panel.open({ ...VIEW, main: ready, requests: [rook], pinned: 'ready' }, 'Day 6');
  const whens = root.all().filter((e) => e.has('mission-card-when')).map((e) => e.textContent);
  expect(whens).toEqual(['When: Any time', 'When: Any time']);
  inOrder(root.shown(), [ready.title, ready.what, `Where: ${ready.where}`, 'When: Any time', rook.title, `Where: ${rook.where}`, 'When: Any time']);
  // A mission with a limit keeps its own, and a warning, a state, has no When line.
  panel.open(VIEW, 'Day 4');
  expect(root.all().filter((e) => e.has('mission-card-when')).map((e) => e.textContent)).toEqual(['When: Late on a day you run']);
});

test('with no main card, NOTHING_ON_BOARD stands where it would be', () => {
  const { panel, root } = built();
  panel.open({ ...VIEW, main: null, pinned: null }, 'Day 4 · gates shut');
  inOrder(root.shown(), ['Mend fences', NOTHING_ON_BOARD, 'Juno']);
});

test('no Today or Tonight line hides its row, label and all', () => {
  const { panel, root } = built();
  panel.open({ ...VIEW, today: null, tonight: null }, 'Day 4 · gates shut');
  const text = root.shown();
  expect(text).not.toContain('Today');
  expect(text).not.toContain('Tonight');
});

const buttons = (root: El): El[] => root.all().filter((e) => e.tag === 'button');

test('the pinned card reads Pinned with no button; the others have a Pin button; a warning has none', () => {
  const { panel, root } = built();
  panel.open(VIEW, 'Day 4');
  const pins = buttons(root).filter((b) => b.getAttribute('data-pin') !== null);
  expect(pins.map((b) => [b.getAttribute('data-pin'), b.textContent])).toEqual([['code', 'Pin']]);
  expect(root.shown()).toContain('Pinned');
});

test('a Pin button calls onPin with its id once, and its card then reads Pinned', () => {
  const { panel, root } = built();
  const pinned: PinId[] = [];
  panel.onPin = (id) => pinned.push(id);
  panel.open(VIEW, 'Day 4');
  buttons(root).find((b) => b.getAttribute('data-pin') === 'code')!.click();
  expect(pinned).toEqual(['code']);
  // Code's card is pinned now, and rescue's has its button back.
  const pins = buttons(root).filter((b) => b.getAttribute('data-pin') !== null);
  expect(pins.map((b) => b.getAttribute('data-pin'))).toEqual(['rescue']);
  expect(panel.isOpen).toBe(true);
});

test("a person's card on the board shows who, what, where, when and the reward, and its Pin button pins it by its own id (SP-6)", () => {
  const { panel, root } = built();
  const story: MissionCard = {
    id: 'story.juno', kind: 'story', stars: 1, title: "Juno's story", what: 'Juno has more to tell you. Go and talk.', where: 'Juno, in the base',
    when: 'By day', who: 'Juno', reward: 'Trust', at: null,
  };
  const ask: MissionCard = {
    id: 'herbs.juno', kind: 'daily', stars: 1, title: 'Herbs for Juno', what: 'Pick the herbs.', where: 'The herb bed', when: 'Today', who: 'Juno',
    reward: 'Trust', at: 'herbBed',
  };
  const pinned: string[] = [];
  panel.onPin = (id) => pinned.push(id);
  panel.open({ ...VIEW, requests: [story, ask] }, 'Day 6');
  inOrder(root.shown(), [
    '★', "Juno's story", 'From Juno', story.what, 'Where: Juno, in the base', 'When: By day', 'Reward: Trust',
    'Herbs for Juno', 'From Juno', ask.what, 'Where: The herb bed', 'When: Today', 'Reward: Trust',
  ]);
  const pins = (): (string | null)[] => buttons(root).map((b) => b.getAttribute('data-pin')).filter((id) => id !== null);
  expect(pins()).toEqual(['story.juno', 'herbs.juno']);
  buttons(root).find((b) => b.getAttribute('data-pin') === 'story.juno')!.click();
  expect(pinned).toEqual(['story.juno']);
  // Juno's card reads Pinned now, and the main card has its button back.
  expect(pins()).toEqual(['rescue', 'herbs.juno']);
  expect(root.all().filter((e) => e.has('mission-card-story') || e.has('mission-card-daily')).length).toBe(2);
});

test('the Close button calls onClose once, hides the panel and makes isOpen false', () => {
  const { panel, root } = built();
  let closed = 0;
  panel.onClose = () => closed++;
  panel.open(VIEW, 'Day 4');
  buttons(root).find((b) => b.textContent === 'Close')!.click();
  expect(closed).toBe(1);
  expect(panel.isOpen).toBe(false);
  expect(root.kids[0].hidden).toBe(true);
});

test('close() hides it without calling onClose (E and Esc do their own resuming)', () => {
  const { panel, root } = built();
  let closed = 0;
  panel.onClose = () => closed++;
  panel.open(VIEW, 'Day 4');
  panel.close();
  expect(closed).toBe(0);
  expect(panel.isOpen).toBe(false);
  expect(root.kids[0].hidden).toBe(true);
});

test('the first button has the focus once it is open', () => {
  const { panel, root, doc } = built();
  panel.open(VIEW, 'Day 4');
  expect(doc.activeElement).toBe(buttons(root)[0]);
});
