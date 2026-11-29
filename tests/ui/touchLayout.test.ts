import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { ROTATE_NOTE, ROTATE_TEXT, RotateGate } from '../../src/ui/rotateGate';
import { STYLES, cssDepth, enclosingBlock } from './css';

// The touch controls and the rotate gate in look A, pinned in the stylesheet (Node has no layout engine): the target
// sizes come from the size tokens at every height, Journal and Pause are placed from tokens and never under the mini
// map, and the rotate card's phone holds still for reduced motion.

const COMPACT = '@media (max-height: 500px)';
const REDUCED = '@media (prefers-reduced-motion: reduce)';

// Comments out first, so a brace or a selector inside one is never read as a rule.
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);

interface Rule {
  selectors: string[];
  /** The block the rule sits in ("@media (max-height: 500px)"), or null at the top level. */
  block: string | null;
  decls: Record<string, string>;
}

/** Every innermost rule in the sheet, in order. */
const RULES: Rule[] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls: Record<string, string> = {};
  for (const d of m[2].split(';')) {
    const i = d.indexOf(':');
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(',').map((s) => s.trim()), block: enclosingBlock(css, depth, m.index + m[1].length), decls };
});

/** A selector's declarations in one block (null: the top level), later rules over earlier, as the cascade has them. */
const decls = (selector: string, block: string | null = null): Record<string, string> =>
  Object.assign({}, ...RULES.filter((r) => r.block === block && r.selectors.includes(selector)).map((r) => r.decls));

/** A selector as it stands in compact: its top-level declarations with the compact block's over them. */
const compact = (selector: string): Record<string, string> => ({ ...decls(selector), ...decls(selector, COMPACT) });

/** Every token on :root, from tokens.css and the lanes' tokens files; in compact, with the compact :root over them. */
const TOKENS = decls(':root');
const COMPACT_TOKENS = { ...TOKENS, ...decls(':root', COMPACT) };

/**
 * A length in px: var() from the tokens (a token not defined takes its fallback; the safe areas are 0), calc(), max()
 * and min() worked out. Fails on anything else.
 */
function px(value: string | undefined, tokens: Record<string, string> = TOKENS): number {
  expect(value, 'a length').toBeTypeOf('string');
  let js = value!;
  for (let i = 0; i < 10 && js.includes('var('); i++) {
    js = js.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name: string, fallback?: string) =>
      name.startsWith('--safe-') ? '0px' : `(${tokens[name] ?? fallback ?? 'NaN'})`);
  }
  js = js.replace(/calc\(/g, '(').replace(/max\(/g, 'M.max(').replace(/min\(/g, 'M.min(').replace(/(-?\d+(?:\.\d+)?)px/g, '$1');
  expect(js.replace(/M\.(max|min)/g, ''), value).toMatch(/^[\d\s.+\-*/(),]*$/); // nothing but numbers and sums left
  return Function('M', `return ${js}`)(Math) as number;
}

/** The subject (last compound selector) is one of the touch lane's: .touch, .touch-*, .rotate-*, but not .touch-mode. */
const isMine = (selector: string): boolean =>
  /\.(touch(-(?!mode(?![\w-])|input(?![\w-]))[\w-]+)?|rotate-[\w-]+)(?![\w-])/.test(selector.split(/\s*[\s>+~]\s*/).pop()!);

/** The five controls and their size in px, at every height. */
const CONTROLS: Record<string, number> = { '.touch-use': 86, '.touch-crouch': 58, '.touch-lantern': 58, '.touch-journal': 44, '.touch-pause': 44 };

test('touch targets: Use 86, Crouch and Lantern 58, Journal and Pause 44, at full size and in compact', () => {
  expect([TOKENS['--touch-use'], TOKENS['--touch-mid'], TOKENS['--touch-small']]).toEqual(['86px', '58px', '44px']);
  for (const [selector, size] of Object.entries(CONTROLS)) {
    const full = decls(selector);
    // From the size tokens, not typed.
    expect([full.width, full.height], selector).toEqual([expect.stringMatching(/^var\(--touch-(use|mid|small)\)$/), full.width]);
    expect([px(full.width), px(full.height)], `${selector} at full size`).toEqual([size, size]);
    const short = compact(selector);
    expect([px(short.width), px(short.height)], `${selector} in compact`).toEqual([size, size]);
  }
});

test('in compact no touch control is under 32 px, and the five controls stay 44 px or more', () => {
  for (const r of RULES.filter((x) => x.block === COMPACT && x.selectors.some(isMine))) {
    for (const k of ['width', 'height', 'min-width', 'min-height']) {
      if (r.decls[k]) expect(px(r.decls[k]), `${r.selectors.join(', ')} ${k}`).toBeGreaterThanOrEqual(32);
    }
  }
  for (const selector of Object.keys(CONTROLS)) {
    const d = compact(selector);
    expect(Math.min(px(d.width), px(d.height)), selector).toBeGreaterThanOrEqual(44);
  }
});

test('touch top-right: Journal and Pause stand on the HUD top line from the size tokens, with no typed pixel sums', () => {
  for (const block of [null, COMPACT]) {
    for (const selector of ['.touch-journal', '.touch-pause']) {
      const d = decls(selector, block);
      for (const k of ['top', 'right', 'width', 'height']) {
        // A token's fallback (for one another lane defines) is no typed length.
        if (d[k]) expect(d[k].replace(/var\((--[\w-]+),[^()]*\)/g, 'var($1)'), `${selector} ${k} (${block ?? 'full size'})`).not.toMatch(/\d+px/);
      }
    }
  }
  // Full size, the HUD lane's top-right contract: on the HUD's top line, at its edge inset.
  const j = decls('.touch-journal'), p = decls('.touch-pause');
  expect(j.top).toBe('calc(var(--hud-top) + var(--safe-top))');
  expect(p.top).toBe(j.top);
  expect(p.right).toBe('calc(var(--hud-edge, 16px) + var(--safe-right))');
  expect(j.right).toBe('calc(var(--hud-edge, 16px) + var(--touch-small) + var(--gap) + var(--safe-right))');
  // Compact: under the smaller pages chip, 8 px in, as today, with the mini map beside them.
  const cj = decls('.touch-journal', COMPACT), cp = decls('.touch-pause', COMPACT);
  expect(cj.top).toBe('calc(var(--touch-top-compact) + var(--safe-top))');
  expect(cp.top).toBe(cj.top);
  expect(px(cj.top, COMPACT_TOKENS)).toBe(42);
  expect(cp.right).toBe('calc(var(--s-2) + var(--safe-right))');
  expect(cj.right).toBe('calc(var(--s-2) + var(--touch-small) + var(--gap) + var(--safe-right))');
  // At every height Journal stands one gap left of Pause, and the two never overlap.
  for (const [jj, pp, tokens] of [[j, p, TOKENS], [compact('.touch-journal'), compact('.touch-pause'), COMPACT_TOKENS]] as const) {
    expect(px(jj.right, tokens) - px(pp.right, tokens)).toBe(px(pp.width, tokens) + px('var(--gap)', tokens));
    expect(px(jj.top, tokens)).toBe(px(pp.top, tokens));
  }
});

test('touch top-right: the mini map never overlaps Journal and Pause, at full size and in compact', () => {
  // `.touch-mode .mini-map` outranks `.mini-map` at any height, so a compact `.mini-map` sits under the top-level touch rule.
  const at = (block: string | null) => {
    const m = (selector: string) => (block ? { ...decls(selector), ...decls(selector, block) } : decls(selector));
    const buttons = block ? compact : decls;
    return {
      map: { ...m('.mini-map'), ...decls('.touch-mode .mini-map'), ...(block ? decls('.touch-mode .mini-map', block) : {}) },
      journal: buttons('.touch-journal'),
      pause: buttons('.touch-pause'),
    };
  };
  for (const block of [null, COMPACT]) {
    const { map, journal, pause } = at(block);
    const where = block ?? 'full size';
    const t = block ? COMPACT_TOKENS : TOKENS;
    const bottom = px(pause.top, t) + px(pause.height, t); // the buttons' lower edge, px down from the top
    const leftIn = px(journal.right, t) + px(journal.width, t); // their left edge, px in from the right
    const below = px(map.top, t) >= bottom;
    const beside = px(map.right, t) >= leftIn;
    expect(below || beside, `${where}: map top ${px(map.top, t)} vs buttons' bottom ${bottom}; map right ${px(map.right, t)} vs their left ${leftIn}`).toBe(true);
    expect(px(journal.top, t), where).toBe(px(pause.top, t));
  }
  // At 640 x 360 (compact) the touch mini map, touchSize square, ends above Crouch's top.
  const { map } = at(COMPACT);
  const crouch = compact('.touch-crouch');
  const crouchTop = 360 - px(crouch.bottom, COMPACT_TOKENS) - px(crouch.height, COMPACT_TOKENS);
  expect(px(map.top, COMPACT_TOKENS) + CONFIG.MAP.mini.touchSize).toBeLessThanOrEqual(crouchTop);
});

test('Use sits bottom right with Crouch over it and Lantern beside it, all centred on it and placed from tokens', () => {
  const use = decls('.touch-use'), crouch = decls('.touch-crouch'), lantern = decls('.touch-lantern');
  for (const [name, d] of Object.entries({ use, crouch, lantern })) {
    for (const k of ['right', 'bottom']) expect(d[k], `${name} ${k}`).not.toMatch(/\d+px/);
  }
  const centre = (d: Record<string, string>) => ({ x: px(d.right) + px(d.width) / 2, y: px(d.bottom) + px(d.height) / 2 });
  const u = centre(use), c = centre(crouch), l = centre(lantern);
  expect(c.x).toBe(u.x);
  expect(l.y).toBe(u.y);
  // A gap between them, and Lantern's left edge where the journal's and the board's gutters (180 px + 12) expect it.
  expect(px(crouch.bottom)).toBe(px(use.bottom) + px(use.height) + px('var(--touch-gap)'));
  expect(px(lantern.right)).toBe(px(use.right) + px(use.width) + px('var(--touch-gap)'));
  expect(px(lantern.right) + px(lantern.width)).toBe(180);
});

test('look A: the controls are HUD chips lettered in the UI face, Use in the accent, a press a little brighter, nothing blurred', () => {
  const button = decls('.touch-button');
  expect(button.background).toBe('var(--c-chip)');
  expect(button['box-shadow']).toBe('inset 0 0 0 2px var(--c-touch-ring)');
  expect(TOKENS['--c-touch-ring']).toBe('rgba(241, 231, 207, 0.55)'); // the mockup's light ring, which still reads at night
  expect(button.font).toContain('var(--font-ui)');
  const use = decls('.touch-use');
  expect([use.color, use['box-shadow']]).toEqual(['var(--c-accent)', 'inset 0 0 0 2px var(--c-accent)']);
  expect(decls('.touch-button.down').background).toBe('var(--c-touch-down)');
  expect(decls('.touch.touch-filming > .touch-skip.down').background).toBe('var(--c-touch-skip-down)');
  // Every colour of the lane's from a token, and no blur anywhere in its rules.
  for (const r of RULES.filter((x) => x.selectors.some(isMine))) {
    for (const [k, v] of Object.entries(r.decls)) {
      expect(k, r.selectors.join(', ')).not.toMatch(/filter/);
      expect(v, `${r.selectors.join(', ')} ${k}`).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    }
  }
});

test('the rotate gate is a look-A card: a panel with the serif ask, the hint in the UI face, opaque behind', () => {
  const gate = decls('.rotate-gate'), card = decls('.rotate-card');
  expect(gate.font).toContain('var(--font-serif)');
  expect(gate.background).toContain('var(--c-rotate-bg)');
  expect(TOKENS['--c-rotate-bg']).toMatch(/^#[0-9a-f]{6}$/); // opaque: nothing of the run shows through
  expect(card.background).toBe('var(--c-panel)');
  expect(card['box-shadow']).toContain('var(--c-line)');
  expect(decls('.rotate-note').font).toContain('var(--font-ui)');
  // The gate is a flex box, which would show through the bare `hidden` attribute.
  expect(decls('.rotate-gate[hidden]').display).toBe('none');
});

test("reduced motion stops the rotate card's phone, which holds still on its side", () => {
  expect(decls('.rotate-phone').animation).toMatch(/^rotate-phone /);
  const still = decls('.rotate-phone', REDUCED);
  expect([still.animation, still.transform]).toEqual(['none', 'rotate(-90deg)']);
  // The block is at the top level of the sheet, so it holds at every size.
  const heads = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)].filter((m) => css.slice(m.index, css.indexOf('}', m.index)).includes('.rotate-phone'));
  expect(heads).toHaveLength(1);
  expect(depth[heads[0].index]).toBe(0);
});

test('the rotate gate puts one card in the middle, the phone over the words', () => {
  class El {
    className = '';
    textContent = '';
    hidden = false;
    readonly children: El[] = [];
    constructor(readonly ownerDocument: unknown) {}
    append(...kids: El[]): void {
      this.children.push(...kids);
    }
    appendChild(kid: El): El {
      this.children.push(kid);
      return kid;
    }
    addEventListener(): void {}
  }
  const win = { innerWidth: 390, innerHeight: 844, addEventListener: () => {} };
  const doc: { defaultView: typeof win; createElement: () => El } = { defaultView: win, createElement: () => new El(doc) };
  const ui = new El(doc);
  const ups: boolean[] = [];
  const gate = new RotateGate(ui as unknown as HTMLElement, () => true, (up) => ups.push(up));
  expect([gate.isOpen, ups]).toEqual([true, [true]]); // touch mode held upright
  const [root] = ui.children;
  expect(root.className).toBe('rotate-gate');
  expect(root.children.map((c) => c.className)).toEqual(['rotate-card']);
  const [card] = root.children;
  expect(card.children.map((c) => c.className)).toEqual(['rotate-phone', 'rotate-words']);
  expect(card.children[1].children.map((c) => [c.className, c.textContent])).toEqual([['rotate-text', ROTATE_TEXT], ['rotate-note', ROTATE_NOTE]]);
});
