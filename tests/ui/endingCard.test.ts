import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { DEATH_CAPTION, reloadCaption, startSave } from '../../src/game/runFlow';
import { runCredits } from '../../src/story/runCredits';
import { EndingCard, endingCardView } from '../../src/ui/endingCard';
import { reloadCard } from '../../src/ui/endingView';
import { Fade } from '../../src/ui/overlays';
import { shelfSvg } from '../../src/ui/keepsakeArt';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The ending card: its words for each ending, then the layer itself on just enough of a DOM to drive it (Node has none).

test('the card the first time (beta spec §17.10): the group, the name, the card line, what comes after, the keepsake, the count, the button', () => {
  expect(endingCardView({ id: 'sunset', first: true }, 7)).toEqual({
    group: 'up',
    groupLabel: 'Climbing',
    heading: 'Sunset',
    line: 'One thing in this game is finished.',
    after: 'After: Reinstall',
    keepsake: 'Keepsake: A sunset photo',
    shelf: { id: 'sunset', first: true },
    count: 'Endings found 7 / 20',
    button: 'Reinstall',
  });
});

test('after the first time: no keepsake, the rest the same', () => {
  expect(endingCardView({ id: 'sunset', first: false }, 9)).toMatchObject({
    heading: 'Sunset', keepsake: null, shelf: { id: 'sunset', first: false }, count: 'Endings found 9 / 20',
  });
});

test('the button follows what comes after: this morning, day 1, or a reinstall', () => {
  expect(endingCardView({ id: 'dc', first: true }, 1).button).toBe('Back to this morning');
  expect(endingCardView({ id: 'idle', first: true }, 1).button).toBe('Back to day 1');
  expect(endingCardView({ id: 'ship', first: true }, 1).button).toBe('Reinstall');
  expect(endingCardView({ id: 'dc', first: true }, 1).after).toBe('After: Rollback');
  expect(endingCardView({ id: 'idle', first: true }, 1).after).toBe('After: Back to day 1');
});

test('the egg has its card and no keepsake', () => {
  expect(endingCardView({ id: 'late', first: true }, 3)).toMatchObject({ heading: 'A Week Late', line: 'It got done without you.', keepsake: null, shelf: null });
});

test('the card over a run after an ending: every ending has one; none after a plain catch or with no reload', () => {
  expect(reloadCard({ id: 'crash', first: true }, 2)).toEqual(endingCardView({ id: 'crash', first: true }, 2));
  expect(reloadCard(null, 2)).toBeNull();
  expect(reloadCard(undefined, 2)).toBeNull();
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
  expect(asks).toEqual(['if (!reload?.ending) run.requestLock();']);
  // Game puts the card up from the same rule, so the two cannot disagree; its close is what asks (game.test.ts).
  const game = readFileSync(new URL('../../src/game/Game.ts', import.meta.url), 'utf8');
  expect(game).toMatch(/const card = reloadCard\(opts\.reload\?\.ending, reachedCount\(opts\.hooks\.book\(\)\)\);\s+if \(card\) this\.ui\.endingCard\.show\(card, \(\) => this\.control\.requestLock\(\), opts\.reload\?\.credits \?\? null\);/);
});

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  readonly style: Record<string, string> & { setProperty?: (k: string, v: string) => void } = { setProperty: (k: string, v: string) => void (this.style[k] = v) } as never;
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
  replaceChildren(...cs: El[]): void {
    this.kids = [];
    this.append(...cs);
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
  card.show(endingCardView({ id: 'dc', first: true }, 4), () => void closed++);
  expect(card.isOpen).toBe(true);
  expect(doc.activeElement).toBe(go);
  expect(go.textContent).toBe('Back to this morning');
  expect(root.all().find((e) => e.tag === 'h2')!.textContent).toBe('Disconnected');
  const texts = root.all().filter((e) => e.tag === 'p' && !e.hidden).map((e) => e.textContent);
  expect(texts).toEqual([
    'At the developer', 'Build interrupted.', 'After: Rollback', 'Keepsake: A small floating piece of wall', 'Endings found 4 / 20',
  ]);
  expect(root.all().find((e) => e.className.startsWith('ending-card-bar'))!.className).toBe('ending-card-bar ending-card-bar-dev');
  // Beta stage 13: the box takes the group's colour, and the keepsake settles onto its shelf the first time.
  expect(root.all().find((e) => e.className.includes('ending-card-box'))!.className).toBe('menu-box ending-card-box book-g-dev');
  const shelf = root.all().find((e) => e.className === 'ending-card-shelf')! as El & { innerHTML: string };
  expect([shelf.hidden, shelf.innerHTML]).toEqual([false, shelfSvg('dc', true)]);
  expect(shelf.innerHTML).toContain('class="shelf-ks arrive"');
  go.click();
  expect(closed).toBe(1);
  expect(card.isOpen).toBe(false);
  expect(doc.activeElement).toBeNull();
  go.click(); // a second click on the hidden card calls nothing again
  expect(closed).toBe(1);
});

test('after the first time the card hides the keepsake line, and the bar takes the group of the ending shown', () => {
  const { card, root } = build();
  card.show(endingCardView({ id: 'ship', first: false }, 5), () => {});
  expect(root.all().filter((e) => e.tag === 'p' && !e.hidden).map((e) => e.textContent)).toEqual([
    'In the base', 'You were a very good test program.', 'After: Reinstall', 'Endings found 5 / 20',
  ]);
  expect(root.all().find((e) => e.className.startsWith('ending-card-bar'))!.className).toBe('ending-card-bar ending-card-bar-stay');
  const shelf = root.all().find((e) => e.className === 'ending-card-shelf')! as El & { innerHTML: string };
  expect(shelf.innerHTML).toContain('class="shelf-ks"'); // already on the shelf: no arrival
  // The egg has no keepsake: no shelf.
  card.show(endingCardView({ id: 'late', first: true }, 5), () => {});
  expect([shelf.hidden, shelf.innerHTML]).toEqual([true, '']);
});

test('the sheet: the group colour on the bar and the label, the name in the serif, the silhouette in the group colour, still for reduced motion', () => {
  expect(STYLES).toMatch(/\n\.ending-card-bar \{\n  align-self: stretch;\n  height: 8px;\n  background: var\(--g, /); // beta 15b: stretch, or the centred column gives it no width
  expect(STYLES).toMatch(/\n\.ending-card-kind \{\n  color: var\(--g, /);
  expect(STYLES).toMatch(/\n\.ending-card-title \{\n  font-family: var\(--font-serif\);/);
  expect(STYLES).toMatch(/\n\.shelf-ks path \{\n  fill: var\(--g, /);
  expect(STYLES).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\n  \.shelf-ks\.arrive \{\n    animation: none;/);
});

test("while an ending card is up the black under it shows no caption: the card says the title, and on a phone the two were read at once (spec 10.1 step 5)", () => {
  // A reload after an ordinary ending starts under a black whose caption is the ending's title, in the middle of the
  // screen, and Game puts the card over it, whose heading is the same title: the card is the ending now ("a short card:
  // the title, one line, and how play goes on"), so the caption under it says nothing more. A plain death has the
  // caption alone, and no card.
  const again = { marks: [], saveWarned: false, deathRefused: false, ending: { id: 'crash', first: false } as const };
  expect(reloadCaption(again)).toBe(reloadCard(again.ending, 1)!.heading);
  expect([reloadCaption({ ...again, ending: null }), reloadCard(null, 1)]).toEqual([DEATH_CAPTION, null]);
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
  card.show(reloadCard(again.ending, 1)!, () => {});
  expect(layer.hidden).toBe(false);
  layer.all().find((e) => e.tag === 'button')!.click();
  expect(layer.hidden).toBe(true);
  // Nothing else hides a caption: a death's, a sleep's and an ending's own fade read as before.
  expect([...css.matchAll(/[^{}]*\.fade-caption[^{]*\{/g)].map((m) => m[0].trim().replace(/\s*\{$/, ''))).toEqual([
    '.fade-caption', '.game-ui:has(> .ending-card:not([hidden])) > .fade > .fade-caption',
  ]);
});

test('after a Reinstall ending the special credits roll first, in the card\'s layer; Continue shows the card, whose button goes on', () => {
  const { doc, card, root, go } = build();
  const c = runCredits(startSave(3, undefined, 4), 'coop')!;
  let closed = 0;
  card.show(endingCardView({ id: 'coop', first: true }, 4), () => void closed++, c);
  const box = root.kids.find((k) => k.className.includes('ending-card-box'))!;
  const roll = root.kids.find((k) => k.className === 'credits-roll')!;
  expect([card.isOpen, card.rolling, box.hidden, roll.hidden]).toEqual([true, true, true, false]);
  const lines = roll.all().filter((e) => e.tag === 'div' && e.kids.length === 0).map((e) => e.textContent);
  expect(lines[0]).toBe('Test #4');
  expect(lines).toContain('Developed by');
  expect(lines.slice(-2)).toEqual(['the dev', 'Protagonist (unnamed)']);
  expect(lines.filter((t) => t === '')).toHaveLength(0); // no one deleted in a fresh run: no blank row
  const next = roll.all().find((e) => e.tag === 'button')!;
  expect([next.textContent, doc.activeElement]).toEqual(['Continue', next]);
  next.click();
  expect([card.isOpen, card.rolling, box.hidden, roll.hidden, closed]).toEqual([true, false, false, true, 0]);
  expect(doc.activeElement).toBe(go);
  go.click();
  expect([card.isOpen, closed]).toEqual([false, 1]);
  // A card with no credits shows at once, with the roll put away.
  card.show(endingCardView({ id: 'dc', first: false }, 4), () => {});
  expect([card.rolling, box.hidden, roll.hidden]).toEqual([false, false, true]);
});

test('the credits sheet: the roll ends on its last line, still under reduced motion; the cut grey, the deleted a blank row', () => {
  expect(STYLES).toMatch(/@keyframes credits-up \{[\s\S]*?to \{\n    transform: translateY\(calc\(var\(--credits-h\) - 100%\)\);/);
  expect(STYLES).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\n  \.credits-view \{\n    overflow-y: auto;[\s\S]*?\.credits-list \{\n    animation: none;/);
  expect(STYLES).toMatch(/\n\.credits-row\.cut \{/);
  expect(STYLES).toMatch(/\n\.credits-row\.deleted \{[^}]*border-bottom:/);
});
