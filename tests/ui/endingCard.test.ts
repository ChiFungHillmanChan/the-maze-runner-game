import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { DEATH_CAPTION, reloadCaption } from '../../src/game/runFlow';
import { EndingCard, endingCardView } from '../../src/ui/endingCard';
import { reloadCard } from '../../src/ui/endingView';
import { Fade } from '../../src/ui/overlays';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The ending card: its words for each ending, then the layer itself on just enough of a DOM to drive it (Node has none).

test('the full card the first time: the title, the kind, what it reveals, that the book has it, and the button', () => {
  expect(endingCardView({ n: 10, first: true })).toEqual({
    heading: 'Ending 10 · Died in the Maze',
    kind: 'Bad',
    reveal: 'Revealed: how Husks eat memories.',
    note: 'Written in your endings book.',
    button: 'Go on from dawn',
  });
});

test('the short card after: no reveal and no note, the rest the same', () => {
  expect(endingCardView({ n: 10, first: false })).toEqual({
    heading: 'Ending 10 · Died in the Maze',
    kind: 'Bad',
    reveal: null,
    note: null,
    button: 'Go on from dawn',
  });
});

test('the button follows how play goes on: from dawn, the exit again, or a new run', () => {
  expect(endingCardView({ n: 10, first: true }).button).toBe('Go on from dawn');
  expect(endingCardView({ n: 1, first: true }).button).toBe('Try the exit again');
  expect(endingCardView({ n: 5, first: false }).button).toBe('New Game');
});

test("the card over a reload: an ordinary ending's full card the first time, and none after a plain death or with no reload", () => {
  expect(reloadCard({ n: 10, first: true })).toEqual(endingCardView({ n: 10, first: true }));
  expect(reloadCard(null)).toBeNull();
  expect(reloadCard(undefined)).toBeNull();
});

test('after the first time the reload has the short card: the title, one line, and how play goes on (spec 10.1 step 5, UI-11)', () => {
  // "After that, the ending is a short card: the title, one line, and how play goes on. This matters most for ending 10."
  // The one line is what the ending's definition says it reveals, as the book's row has it; the button says how play goes on.
  expect(reloadCard({ n: 10, first: false })).toEqual({
    heading: 'Ending 10 · Died in the Maze',
    kind: 'Bad',
    reveal: 'Revealed: how Husks eat memories.',
    note: null,
    button: 'Go on from dawn',
  });
  expect(reloadCard({ n: 17, first: false })).toMatchObject({ heading: 'Ending 17 · The Newcomer', reveal: 'Revealed: they come from the same place as you.', note: null, button: 'Go on from dawn' });
});

test('a run that starts under that card asks for no pointer lock: its one button needs the cursor, and its close asks (UI-4)', () => {
  // main.ts's startRun, read as text (it is the page's entry and runs nowhere else): from the run's start to the end of
  // the function, the only lock it asks for is the one the card's rule allows.
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  const from = main.indexOf('function startRun(');
  const start = main.indexOf('run.start();', from);
  expect(from).toBeGreaterThan(0);
  expect(start).toBeGreaterThan(from);
  const rest = main.slice(start, main.indexOf('\n}\n', start));
  const asks = [...rest.matchAll(/^.*\brequestLock\(\).*$/gm)].map((m) => m[0].trim());
  expect(asks).toEqual(['if (reloadCard(reload?.ending) === null) run.requestLock();']);
  // Game puts the card up from the same rule, so the two cannot disagree; its close is what asks (game.test.ts).
  const game = readFileSync(new URL('../../src/game/Game.ts', import.meta.url), 'utf8');
  expect(game).toMatch(/const card = reloadCard\(opts\.reload\?\.ending\);\s+if \(card\) this\.ui\.endingCard\.show\(card, \(\) => this\.control\.requestLock\(\)\);/);
});

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  readonly style: Record<string, string> = {};
  kids: El[] = [];
  parent: El | null = null;
  private readonly listeners = new Map<string, ((e: { stopPropagation(): void }) => void)[]>();
  constructor(readonly ownerDocument: { activeElement: El | null } | null, readonly tag = 'div') {}
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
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
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur(): void {
    if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = null;
  }
  contains(o: El | null): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
}

afterEach(() => void vi.unstubAllGlobals());

function build() {
  vi.stubGlobal('HTMLElement', El); // Layer.hide asks whether the focused element is one
  const doc: El & { activeElement: El | null; createElement(tag: string): El } = Object.assign(new El(null, 'document'), {
    activeElement: null as El | null,
    createElement: (tag: string): El => new El(doc, tag),
  });
  const ui = doc.appendChild(new El(doc));
  const card = new EndingCard(ui as unknown as HTMLElement);
  const root = ui.kids[0];
  const go = root.all().find((e) => e.tag === 'button')!;
  return { doc, card, root, go };
}

test('show opens the card with the button focused; the button closes it and calls onClose once', () => {
  const { doc, card, root, go } = build();
  expect(card.isOpen).toBe(false);
  let closed = 0;
  card.show(endingCardView({ n: 10, first: true }), () => void closed++);
  expect(card.isOpen).toBe(true);
  expect(doc.activeElement).toBe(go);
  expect(go.textContent).toBe('Go on from dawn');
  const texts = root.all().filter((e) => e.tag === 'p' && !e.hidden).map((e) => e.textContent);
  expect(texts).toEqual(['Bad', 'Revealed: how Husks eat memories.', 'Written in your endings book.']);
  go.click();
  expect(closed).toBe(1);
  expect(card.isOpen).toBe(false);
  expect(doc.activeElement).toBeNull();
  go.click(); // a second click on the hidden card calls nothing again
  expect(closed).toBe(1);
});

test('the short card hides the reveal and the note', () => {
  const { card, root } = build();
  card.show(endingCardView({ n: 10, first: false }), () => {});
  expect(root.all().filter((e) => e.tag === 'p' && !e.hidden).map((e) => e.textContent)).toEqual(['Bad']);
});

test("the reload's short card on the layer: the title, the kind, its one line and the button; no note about the book", () => {
  const { card, root, go } = build();
  let closed = 0;
  card.show(reloadCard({ n: 10, first: false })!, () => void closed++);
  expect(root.all().find((e) => e.tag === 'h2')!.textContent).toBe('Ending 10 · Died in the Maze');
  expect(root.all().filter((e) => e.tag === 'p' && !e.hidden).map((e) => e.textContent)).toEqual(['Bad', 'Revealed: how Husks eat memories.']);
  expect(go.textContent).toBe('Go on from dawn');
  go.click();
  expect([closed, card.isOpen]).toEqual([1, false]);
});

test("while an ending card is up the black under it shows no caption: the card says the title, and on a phone the two were read at once (spec 10.1 step 5)", () => {
  // A reload after an ordinary ending starts under a black whose caption is the ending's title, in the middle of the
  // screen, and Game puts the card over it, whose heading is the same title: the card is the ending now ("a short card:
  // the title, one line, and how play goes on"), so the caption under it says nothing more. A plain death has the
  // caption alone, and no card.
  const again = { marks: [], saveWarned: false, deathRefused: false, ending: { n: 10, first: false } as const };
  expect(reloadCaption(again)).toBe(reloadCard(again.ending)!.heading);
  expect([reloadCaption({ ...again, ending: null }), reloadCard(null)]).toEqual([DEATH_CAPTION, null]);
  // On a full-size screen the card lies over the caption's line (when the title is no wider than the card). A short
  // screen's card sits at the top, so that it can scroll, and the layer behind it lets the black show through: at
  // 568x320 the caption's line, 140 to 180 px down, showed under the short card, which ends at 154; at 640x360 it
  // showed whole under the short card and the full one.
  vi.stubGlobal('HTMLElement', El);
  const doc: El & { activeElement: El | null; createElement(tag: string): El } = Object.assign(new El(null, 'document'), {
    activeElement: null as El | null,
    createElement: (tag: string): El => new El(doc, tag),
  });
  const ui = doc.appendChild(new El(doc));
  new Fade(ui as unknown as HTMLElement);
  const card = new EndingCard(ui as unknown as HTMLElement);
  // The black and the card are both children of the root they are built into, and the caption is the black's own.
  const [fade, layer] = ui.kids;
  expect([fade.className, fade.kids.map((k) => k.className)]).toEqual(['fade', ['fade-caption']]);
  expect(layer.className.split(' ')).toContain('ending-card');
  // GameUi builds them into its own root, the run's UI.
  const gameUi = readFileSync(new URL('../../src/game/gameUi.ts', import.meta.url), 'utf8');
  expect(gameUi).toContain("className: 'game-ui'");
  expect(gameUi).toContain('this.fade = new Fade(this.root);');
  expect(gameUi).toContain('this.endingCard = new EndingCard(this.root);');
  // So one rule, at every size: while the card is up (the layer is hidden otherwise), the caption is not shown. The
  // black itself stays, and the caption is back for the black's own hold once the card's button has put the card away.
  const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
  const heads = ruleHeads(css, '.game-ui:has(> .ending-card:not([hidden])) > .fade > .fade-caption');
  expect(heads).toHaveLength(1);
  expect(enclosingBlock(css, cssDepth(css).depth, heads[0])).toBeNull();
  expect(css.slice(heads[0] + 1, css.indexOf('}', heads[0])).trim()).toBe('visibility: hidden;');
  card.show(reloadCard(again.ending)!, () => {});
  expect(layer.hidden).toBe(false);
  layer.all().find((e) => e.tag === 'button')!.click();
  expect(layer.hidden).toBe(true);
  // Nothing else hides a caption: a death's, a sleep's and an ending's own fade read as before.
  expect([...css.matchAll(/[^{}]*\.fade-caption[^{]*\{/g)].map((m) => m[0].trim().replace(/\s*\{$/, ''))).toEqual([
    '.fade-caption', '.game-ui:has(> .ending-card:not([hidden])) > .fade > .fade-caption',
  ]);
});
