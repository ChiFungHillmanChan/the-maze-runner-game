import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The UI/UX review's layout fixes (beta 15b), pinned in the stylesheet's text (Node has no layout engine): the phone's
// top band, the slip, the board, the close-up, the terminal and the editor at 568x320, and the ending card's bar.

const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);
const COMPACT = '@media (max-height: 500px)';

test('a remembered name cannot cover the journal’s timed mission or contact count', () => {
  // Nor the page that tells it (blind play, 2026-12-27: "A name, remembered: Remy" over Remy's own page).
  const selector = '.game-ui:has(> .journal:not([hidden]) :is(.journal-missions, .journal-pages):not([hidden])) > .toast';
  expect(rule(selector, '@media (min-height: 501px) and (max-height: 849px)').visibility).toBe('hidden');
  // With room under the book, the map tab too: the toast lay over the map's north (2026-12-27).
  const at = rule(selector.replace('.journal-pages)', '.journal-pages, .journal-map-pane)'), '@media (min-height: 850px)');
  expect([at.top, at.bottom, at.transform]).toEqual(['auto', 'calc(8px + var(--safe-bottom))', 'translateX(-50%)']);
});

test("the dev's caption leaves the journal's tabs and the duty board alone", () => {
  // Blind play, 2026-12-27: it stood over the tabs' names, and on the board's held clock it hung at `dev ▸ T`.
  const tall = '@media (min-height: 501px)';
  expect(rule('.game-ui:has(> .journal:not([hidden])) > .dev-caption', tall).top).toBe('calc(var(--hud-top) + var(--safe-top))');
  expect(rule('.game-ui:has(> .journal:not([hidden])):has(> .dev-caption:not([hidden])) .hud-compass', tall).visibility).toBe('hidden');
  expect(rule('.game-ui:has(> .mission-board:not([hidden])) > .dev-caption').visibility).toBe('hidden');
});

test("a toast stands above the duty board's sheet, never on its tabs or replies", () => {
  const tall = '@media (min-height: 501px)';
  expect(rule('.game-ui:has(> .mission-board:not([hidden])) > .toast', tall)).toMatchObject({ top: 'calc(56px + var(--safe-top))', transform: 'translateX(-50%)' });
  expect(rule('.mission-board.duty-board', tall)['padding-top']).toContain('128px'); // the strip it stands in
});

test("the duty board's tabs stay where they are when its paper changes size", () => {
  expect(rule('.mission-board.duty-board', '@media (min-height: 501px)')['align-items']).toBe('flex-start');
});

/** The declarations of every rule with exactly `selector` in the block `media` (null: the top level), merged in order. */
function rule(selector: string, media: string | null = null): Record<string, string> {
  const out: Record<string, string> = {};
  const heads = ruleHeads(css, selector).filter((at) => enclosingBlock(css, depth, at) === media);
  expect(heads.length, `a rule for ${selector} in ${media ?? 'the top level'}`).toBeGreaterThan(0);
  for (const at of heads) {
    for (const d of css.slice(at + 1, css.indexOf('}', at)).split(';')) {
      const [k, v] = d.split(/:(.+)/s).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  return out;
}

/** The room between Journal and Pause's column on the right and the same on the left, as the compact touch rules write it. */
const BESIDE_BUTTONS = 'calc(100% - 2 * (var(--hud-edge) + 2 * (var(--touch-small) + var(--gap)) + var(--gap) + var(--safe-right)))';

test('bed names clear the dev caption and leave the screen during a rollback', () => {
  expect(rule('.game-ui:has(> .dev-caption:not([hidden])) > .cut-plate').top).toContain('2.9 * var(--dev-caption-size)');
  expect(rule('.game-ui:has(> .fade:not([hidden])) > .cut-plate').visibility).toBe('hidden');
});

test("the phone's top band: the caption, the bed's plate and the call ring each have the middle, and the card and map step aside", () => {
  // Touch: the mini map stands left of Journal and Pause, so the middle is bounded by the buttons, and the map steps aside.
  expect(rule('.game-ui.touch-mode > .dev-caption', COMPACT)['max-width']).toBe(BESIDE_BUTTONS);
  expect(rule('.game-ui.touch-mode > .cut-plate', COMPACT)['max-width']).toBe(BESIDE_BUTTONS);
  const reading = rule('.game-ui.touch-mode:has(> .journal:not([hidden])) > .dev-caption', COMPACT);
  expect(reading).toMatchObject({ left: 'auto', transform: 'none', 'max-width': '176px' });
  // No touch: the plate keeps between the mini maps, as the caption does.
  expect(rule('.cut-plate', COMPACT)['max-width']).toBe('calc(100% - 2 * (var(--mini-size) + var(--hud-edge) + var(--gap)))');
  const aside = rule('.game-ui:has(> :is(.dev-caption, .cut-plate):not([hidden]), .call-ring-names:not([hidden])) :is(.hud-objective, .hud-pin, .hud-glow, .hud-duty, .task-hud)', COMPACT);
  expect(aside.visibility).toBe('hidden');
  const map = rule('.game-ui.touch-mode:has(> :is(.dev-caption, .cut-plate):not([hidden]), .call-ring-names:not([hidden])) .mini-map', COMPACT);
  expect(map.visibility).toBe('hidden');
  // The ring's own plate is the Husk's while it is open: the world's plates step aside, at every size.
  expect(rule('.game-ui:has(.call-ring-names:not([hidden])) .husk-plates').visibility).toBe('hidden');
});

test("the patch slip: tags in capitals you can read; on the phone one row a patch, clear of Lantern", () => {
  const tag = rule('.patch-slip-tag');
  expect([tag['font-variant-caps'], tag['text-transform'], tag['font-size']]).toEqual(['normal', 'uppercase', '0.85em']);
  const line = rule('.patch-slip-line', COMPACT);
  expect([line['white-space'], line.overflow, line['text-overflow']]).toEqual(['nowrap', 'hidden', 'ellipsis']);
  expect(rule('.patch-slip-lines', COMPACT)['max-height']).toBe('none');
  const touch = rule('.game-ui.touch-mode > .patch-slip', COMPACT);
  expect([touch.left, touch.transform]).toEqual(['auto', 'none']);
  expect(touch.right).toBe('calc(var(--touch-edge) + var(--touch-use) + 2 * var(--touch-gap) + var(--touch-mid) + var(--safe-right))');
  expect(touch.width).toBe('min(300px, calc(100% - var(--touch-edge) - var(--touch-use) - 2 * var(--touch-gap) - var(--touch-mid) - 2 * var(--hud-edge)))');
});

test('the duty board on the phone is full screen, over the HUD and the touch buttons', () => {
  const board = rule('.duty-board', COMPACT);
  expect(board['z-index']).toBe('var(--z-panel)');
  expect(board.padding).toBe('var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)');
  const sheet = rule('.duty-board .mission-board-sheet', COMPACT);
  expect([sheet.width, sheet.height, sheet['border-radius']]).toEqual(['100%', '100%', '0']);
});

test("the keepsake close-up: no key hint on touch, and the touch buttons step aside", () => {
  expect(rule('html.touch-input .keepsake-closeup-keys').display).toBe('none');
  expect(rule('.game-ui.keepsake-up > .touch').visibility).toBe('hidden');
});

test("the terminal on the phone: once page 7 prints the locked fields step aside, so the sheet is in view", () => {
  expect(rule('.script-terminal:has(.dev-page7:not([hidden])) .dev-form', '@media (max-height: 420px)').display).toBe('none');
});

test("the editor on the phone: the grid at the left, the height's size, and the tools beside it", () => {
  const box = rule('.editor-box', COMPACT);
  expect([box.display, box['grid-template-columns']]).toEqual(['grid', 'auto minmax(0, 1fr)']);
  const grid = rule('.editor-grid', COMPACT);
  expect([grid['grid-column'], grid['grid-row']]).toEqual(['1', '1 / 6']);
  expect(grid.width).toBe('calc((100vh - var(--safe-top) - var(--safe-bottom) - 76px) * 9 / 7)');
  expect(rule('.editor-tools', COMPACT)['grid-template-columns']).toBe('1fr 1fr');
});

test("the ending card's group bar spans the card (a centred column would give it no width)", () => {
  expect(rule('.ending-card-bar')['align-self']).toBe('stretch');
});

test("the endings' screens: the credits readable, the monitor's light and the void clear of the skip hint", () => {
  // Release's title and slip are never up together (0.6–7.5 s, then 9 s on), so the title has no place of its own on a phone.
  expect(css).not.toMatch(/@media \(max-height: 500px\)[^@]*\n  \.es-title \{/);
  const tokens = readFileSync(new URL('../../src/ui/styles/tokens-endings-a.css', import.meta.url), 'utf8').split('@media all and (max-height: 500px)');
  const tok = (name: string, compact: boolean): string => new RegExp(`${name}:\\s*([^;]+);`).exec(tokens[compact ? 1 : 0])![1];
  expect(parseFloat(tok('--endfx-credits-size', false))).toBeGreaterThanOrEqual(14);
  expect(parseFloat(tok('--endfx-credits-size', true))).toBeGreaterThanOrEqual(12);
  const led = rule('.endfx-monitor-led');
  expect([led.left, led.right]).toEqual(['calc(var(--endfx-bezel) + 4%)', 'auto']); // the skip hint is at the right
  const skip = rule('.game-ui:has(> .endfx > .endfx-white:not([hidden])) .cutscene-skip');
  expect(skip.background).toBe('rgba(0, 0, 0, 0.55)');
});

test("the book's map: the web fills the journal's pane; on a phone its labels are bigger, and the title's book fits over Close", () => {
  expect(rule('.journal-endings .book-map')['max-height']).toBe('calc(var(--map) - 1.9em - 48px)');
  expect(rule('.book-label', COMPACT)['font-size']).toBe('20px');
  expect(rule('.book-node.unfound .book-label', COMPACT)['font-size']).toBe('17px');
  expect(rule('.menu-endings .endings-title', COMPACT).display).toBe('none');
  expect(rule('.menu-endings .book-map', COMPACT)['max-height']).toBe('calc(100 * var(--vh) - 150px - var(--safe-top) - var(--safe-bottom))');
});

test("the title: the scenes' row stands clear of the test's number below it; a phone's reinstalled title keeps its menu in view; the folder beside the name", () => {
  expect(rule('.menu-title:has(.title-test:not([hidden])) .title-scenes')['margin-bottom']).toBe('22px');
  expect(rule('.menu-title:has(.title-test:not([hidden])) .title-scenes', COMPACT)['margin-bottom']).toBe('16px');
  expect(rule('.menu-title:has(.title-reinstalled:not([hidden])) .menu-tag', COMPACT).display).toBe('none');
  const folder = rule('.title-folder');
  expect([folder.left, folder.right]).toEqual(['calc(100% + 0.12em)', 'auto']);
});

test("night 7's talk is on the board (S7.4 'Board UI, handwritten'): cork, a paper card, the dev's line in their pen", () => {
  const box = rule('.night-talk-box');
  expect([box.background, box.border]).toEqual(['var(--c-cork)', '1px solid var(--c-cork-edge)']);
  const card = rule('.night-talk-card');
  expect([card.background, card.color]).toEqual(['var(--c-cast-card)', 'var(--c-ink)']);
  const dev = rule('.night-talk-dev');
  expect([dev.color, dev.font]).toEqual(['var(--c-dev-pen)', 'var(--font-hand)']);
  expect(css).not.toMatch(/\.night-talk-box[^{]*\{[^}]*--font-mono/);
  expect(rule('.night-talk-dev', COMPACT)['font-size']).toBe('17px');
});

test("the console's '……' log reads as a log, not a speck: bigger, spaced", () => {
  const s = rule('.dev-scroll');
  expect([s['font-size'], s['letter-spacing'], s['line-height']]).toEqual(['1.6em', '0.25em', '1']);
});

test("the board's line you caused: one unbroken pink underline under the text, as the slip's", () => {
  const m = rule('.duty-slip-line.mine');
  expect([m['text-decoration'], m['text-underline-offset'], m['text-decoration-skip-ink']]).toEqual(['underline 2px var(--c-stamp)', '3px', 'none']);
});

/** A z token's value, from whichever tokens file defines it. */
function zOf(name: string): number {
  const m = new RegExp(`${name}:\\s*(\\d+);`).exec(STYLES);
  expect(m, name).not.toBeNull();
  return Number(m![1]);
}

test("the endings' two layers in a set order: the dev's caption, then the screens put up in the picture, then the effects the picture is seen through, all under the scene's bars, subtitles, card and fade", () => {
  const order = ['--z-toast', '--z-dev', '--z-ending-screens', '--z-endfx', '--z-cutscene', '--z-handback', '--z-fade', '--z-card'].map(zOf);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(new Set(order).size).toBe(order.length); // no two layers tie (a tie is the DOM's order, not ours)
  expect(zOf('--z-ending-screens')).toBeGreaterThan(zOf('--z-panel'));
});

test("the endings' slips have one look, the run's patch slip's: the receipt paper, the dev's ink and face, the perforated top", () => {
  const paper = rule('.dev-slip');
  expect(paper.background).toContain('var(--c-dev-paper)');
  expect([paper.color, paper.font]).toEqual(['var(--c-dev-ink)', '500 var(--dev-slip-size)/1.45 var(--font-dev)']);
  expect(paper.mask).toContain('radial-gradient');
  // Each slip keeps only its place and its size: no paper, ink, face, frame or tilt of its own.
  for (const s of ['.patch-slip', '.endfx-slip', '.es-slip']) {
    const own = rule(s);
    for (const k of ['background', 'color', 'font-family', 'border', 'mask', 'box-shadow']) expect(own[k], `${s} ${k}`).toBeUndefined();
    expect(own.transform ?? '', s).not.toContain('rotate');
  }
  expect(css).not.toMatch(/\.endfx-slip::before/); // the old pin
});

test("the screens near the top stand inside a filming scene's bars (Release's slip and title were under the top bar)", () => {
  expect(rule('.es-slip').inset).toBe('calc(max(var(--cutscene-bar, 0px), var(--safe-top)) + 18px) auto auto calc(18px + var(--safe-left))');
  expect(rule('.es-title').inset).toBe('calc(max(var(--cutscene-bar, 0px), var(--safe-top)) + 4vh) 0 auto 0');
});

test("the duty board on a phone in touch mode reaches the right edge too (the touch rule kept Pause's column clear)", () => {
  expect(rule('.touch-mode .duty-board', COMPACT)['padding-right']).toBe('var(--safe-right)');
});

test("a toast on a phone: its top under the clock chip, the card and task aside while it is up, and under the dev's caption while one is", () => {
  const t = rule('.toast', COMPACT);
  expect([t.top, t.transform]).toEqual(['calc(56px + var(--safe-top))', 'translateX(-50%)']);
  expect(rule('.touch-mode .toast', COMPACT).transform).toBe('none');
  expect(rule('.game-ui:has(> .toast.show) :is(.hud-objective, .hud-pin, .hud-glow, .hud-duty, .task-hud)', COMPACT).visibility).toBe('hidden');
  expect(rule('.game-ui:has(> .dev-caption:not([hidden])) .toast', COMPACT).top).toBe('calc(34% + var(--safe-top))');
});

test("the journal's book map on a phone: the web fills the pane under the page bar, its head and the tap line; on a narrow touch map the labels give way to the tap line", () => {
  expect(rule('.journal-endings .book-map', COMPACT)['max-height']).toBe('calc(var(--map-h) - 48px - 3.3em - 12px)');
  expect(rule('.book-page.book-touch .book-label', '@media (max-height: 500px) and (max-width: 699px)').display).toBe('none');
  expect(css).not.toMatch(/\.book-[a-z-]+[^{]*\{[^}]*container(-type)?:/); // no size container on the book
  // The page's touch class is its own: the touch layer's root is `.touch` (absolute over the whole screen).
  expect(css).not.toMatch(/\.book-page\.touch\b/);
  expect(rule('.book-tapname').display).toBe('none');
  // The title's book scrolls: by touch its map leaves the tap line's room above Close, so the line is in view.
  expect(rule('.menu-endings .book-touch .book-map', COMPACT)['max-height']).toBe('calc(100 * var(--vh) - 150px - 1.6em - var(--safe-top) - var(--safe-bottom))');
  expect(rule('.book-page.book-touch .book-tapname').display).toBe('block');
});
