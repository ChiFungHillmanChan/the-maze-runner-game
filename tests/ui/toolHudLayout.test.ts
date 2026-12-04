import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { STYLES, cssDepth, enclosingBlock } from './css';

// The delete tool's touch buttons laid out from the stylesheet (Node has no layout engine), on a phone on its side
// (568 × 320, the compact layout) and a tablet (1024 × 768): Raise / Lower over Crouch, under Journal and Pause, clear of
// every other button, the mini map and each other; Delete in Crouch's place while the tool is up (Crouch and Lantern
// are put away then), clear of the rest.

const COMPACT = '@media (max-height: 500px)';
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);

interface Rule {
  selectors: string[];
  block: string | null;
  decls: Record<string, string>;
}

const RULES: Rule[] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls: Record<string, string> = {};
  for (const d of m[2].split(';')) {
    const i = d.indexOf(':');
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(',').map((s) => s.trim()), block: enclosingBlock(css, depth, m.index + m[1].length), decls };
});

const decls = (selector: string, block: string | null = null): Record<string, string> =>
  Object.assign({}, ...RULES.filter((r) => r.block === block && r.selectors.includes(selector)).map((r) => r.decls));

/** A length in px from the tokens (the safe areas 0): var(), calc(), max() and min() worked out. */
function px(value: string | undefined, tokens: Record<string, string>): number {
  expect(value, 'a length').toBeTypeOf('string');
  let js = value!;
  for (let i = 0; i < 10 && js.includes('var('); i++) {
    js = js.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name: string, fallback?: string) =>
      name.startsWith('--safe-') ? '0px' : `(${tokens[name] ?? fallback ?? 'NaN'})`);
  }
  js = js.replace(/calc\(/g, '(').replace(/max\(/g, 'M.max(').replace(/min\(/g, 'M.min(').replace(/(-?\d+(?:\.\d+)?)px/g, '$1');
  expect(js.replace(/M\.(max|min)/g, ''), value).toMatch(/^[\d\s.+\-*/(),]*$/);
  return Function('M', `return ${js}`)(Math) as number;
}

interface Box { x0: number; y0: number; x1: number; y1: number }

const SCREENS = [
  { name: '568 × 320', w: 568, h: 320, compact: true },
  { name: '1024 × 768', w: 1024, h: 768, compact: false },
];

/** A control's box on `screen`, from its right/bottom (or right/top) and size, as the sheet places it. */
function box(screen: (typeof SCREENS)[number], ...selectors: string[]): Box {
  const tokens = screen.compact ? { ...decls(':root'), ...decls(':root', COMPACT) } : decls(':root');
  const d = Object.assign({}, ...selectors.map((s) => ({ ...decls(s), ...(screen.compact ? decls(s, COMPACT) : {}) })));
  const w = d.width ? px(d.width, tokens) : CONFIG.MAP.mini.touchSize, h = d.height ? px(d.height, tokens) : CONFIG.MAP.mini.touchSize;
  const x1 = screen.w - px(d.right, tokens), x0 = x1 - w;
  const y0 = d.top !== undefined ? px(d.top, tokens) : screen.h - px(d.bottom, tokens) - h;
  return { x0, y0, x1, y1: y0 + h };
}

const apart = (a: Box, b: Box): boolean => a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0;
const inside = (a: Box, s: { w: number; h: number }): boolean => a.x0 >= 0 && a.y0 >= 0 && a.x1 <= s.w && a.y1 <= s.h;

test('the two buttons are 44 px or more, from the size tokens', () => {
  expect(decls('.tool-toggle').width).toBe('var(--touch-small)');
  expect(decls('.tool-fire').width).toBe('var(--touch-mid)');
  for (const s of SCREENS) {
    for (const sel of ['.tool-toggle', '.tool-fire']) {
      const b = box(s, sel);
      expect(Math.min(b.x1 - b.x0, b.y1 - b.y0), `${sel} ${s.name}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('Raise / Lower is clear of every button, the mini map and Delete; Delete stands in Crouch\'s place, clear of the rest', () => {
  for (const s of SCREENS) {
    const toggle = box(s, '.tool-toggle'), fire = box(s, '.tool-fire');
    const others: Record<string, Box> = {
      use: box(s, '.touch-use'), crouch: box(s, '.touch-crouch'), lantern: box(s, '.touch-lantern'), mouth: box(s, '.call-ring-mouth'),
      journal: box(s, '.touch-journal'), pause: box(s, '.touch-pause'), map: box(s, '.touch-mode .mini-map'),
    };
    expect(inside(toggle, s) && inside(fire, s), s.name).toBe(true);
    expect(apart(toggle, fire), `${s.name}: toggle and Delete`).toBe(true);
    for (const [name, b] of Object.entries(others)) expect(apart(toggle, b), `${s.name}: toggle and ${name}`).toBe(true);
    // Delete is where Crouch was; Crouch and Lantern are away while the tool is up.
    expect([fire.x0, fire.y0, fire.x1, fire.y1]).toEqual([others.crouch.x0, others.crouch.y0, others.crouch.x1, others.crouch.y1]);
    for (const name of ['use', 'mouth', 'journal', 'pause', 'map']) expect(apart(fire, others[name]), `${s.name}: Delete and ${name}`).toBe(true);
  }
  // The one rule that puts Crouch and Lantern away while the tool is up, at the top level, at every size.
  const away = /^\.game-ui:has\(> \.tool-hud\.raised:not\(\[hidden\]\)\) \.touch > :is\(\.touch-crouch, \.touch-lantern\) \{\s*display: none;\s*\}/m.exec(css);
  expect(away).not.toBeNull();
  expect(depth[away!.index]).toBe(0);
});
