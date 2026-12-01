import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The dev's layer (beta §17): its type and colours, its layers, and where the caption and the slip stand, pinned in the
// stylesheet's text (Node has no layout engine), down to a 568x320 phone.

const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);
const COMPACT = '@media (max-height: 500px)';
const read = (f: string): string => readFileSync(new URL(`../../src/ui/styles/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function rule(selector: string, compact = false): Record<string, string> {
  const out: Record<string, string> = {};
  const heads = ruleHeads(css, selector).filter((at) => (enclosingBlock(css, depth, at) === COMPACT) === compact);
  expect(heads.length, `a ${compact ? 'compact ' : ''}rule for ${selector}`).toBeGreaterThan(0);
  for (const at of heads) {
    for (const d of css.slice(at + 1, css.indexOf('}', at)).split(';')) {
      const [k, v] = d.split(/:(.+)/s).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  return out;
}

function token(file: string, name: string, compact = false): string {
  const text = read(file);
  const at = text.search(/@media (all and )?\(max-height: 500px\)/);
  const part = compact ? text.slice(at) : at < 0 ? text : text.slice(0, at);
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(part);
  expect(m, `${name} in ${file}${compact ? ' (compact)' : ''}`).not.toBeNull();
  return m![1]!.trim();
}
const px = (file: string, name: string, compact = false): number => parseFloat(token(file, name, compact));

test("the dev's layer: JetBrains Mono, cream on near-black, missing-texture pink", () => {
  expect(token('tokens-voice.css', '--font-dev')).toBe("'JetBrains Mono', var(--font-mono)");
  expect(token('tokens-voice.css', '--c-dev-pink')).toBe('#ff5cb4');
  expect(rule('.dev-caption').font).toContain('var(--font-dev)');
  expect(rule('.dev-slip').font).toContain('var(--font-dev)'); // the patch slip's paper and face, shared by every slip (beta 15b)
  expect(rule('.patch-slip-line.mine .patch-slip-text')['text-decoration']).toContain('var(--c-dev-pink)');
  expect(rule('.hud-build-tick.pink').background).toBe('var(--c-dev-pink)');
});

test('layers: the caption and slip over the HUD and toast, under a scene; the opening line over the black, under menus', () => {
  const z = (n: string, f = 'tokens.css'): number => Number(token(f, n));
  const dev = z('--z-dev', 'tokens-voice.css'), sys = z('--z-dev-system', 'tokens-voice.css');
  expect(dev).toBeGreaterThan(z('--z-toast'));
  expect(dev).toBeLessThan(z('--z-cutscene'));
  expect(sys).toBeGreaterThan(z('--z-fade'));
  expect(sys).toBeLessThan(z('--z-menu'));
  for (const s of ['.dev-caption', '.dev-system', '.patch-slip']) expect(rule(s)['pointer-events'], s).toBe('none');
});

test('the caption stands under the compass, between the corner stacks; at 568x320 between the mini maps', () => {
  const c = rule('.dev-caption');
  expect(c.top).toBe('calc(var(--hud-top) + var(--safe-top) + var(--chip-h) + var(--gap))');
  expect(c['max-width']).toBe('min(var(--dev-caption-w), calc(100% - 2 * (var(--stack-tl-w) + var(--hud-edge) + var(--gap))))');
  expect(rule('.dev-caption', true)['max-width']).toBe('calc(100% - 2 * (var(--mini-size) + var(--hud-edge) + var(--gap)))');
  // 568 wide: the room left between the mini maps' widest, and how many characters a line of it holds (mono: 0.6 em).
  expect(token('tokens-hud.css', '--hud-edge', true)).toBe('var(--s-2)');
  const room = 568 - 2 * (px('tokens.css', '--mini-size') + px('tokens.css', '--s-2') + 8);
  expect(room).toBeGreaterThanOrEqual(260);
  const chars = (room - 2 * 9) / (0.6 * px('tokens-voice.css', '--dev-caption-size', true));
  expect(chars).toBeGreaterThanOrEqual(38); // a 112-character line in three rows
  // While it speaks on a short screen the Today card, its lines and the task panel step aside, without a reflow (beta 15b
  // adds the bed's plate, the ring and the task panel to the rule: tests/ui/reviewLayout.test.ts).
  expect(rule('.game-ui:has(> :is(.dev-caption, .cut-plate):not([hidden]), .call-ring-names:not([hidden])) :is(.hud-objective, .hud-pin, .hud-glow, .hud-duty, .task-hud)', true).visibility).toBe('hidden');
});

test('the slip rises at the bottom right (bottom centre in touch mode), fits a phone, and is put away while a scene films', () => {
  const s = rule('.patch-slip');
  expect([s.right, s.bottom]).toEqual(['calc(var(--hud-edge) + var(--safe-right))', 'calc(var(--hud-edge) + var(--safe-bottom))']);
  expect(rule('.patch-slip.up').translate).toBe('0 0');
  expect(rule('.game-ui.touch-mode > .patch-slip')).toMatchObject({ right: 'auto', left: '50%' });
  expect(px('tokens-voice.css', '--dev-slip-w', true)).toBeLessThanOrEqual(568 / 2);
  // Beta 15b: on a phone one row a patch, cut with an ellipsis, rather than the rows past the fourth cut off.
  expect(rule('.patch-slip-lines', true)['max-height']).toBe('none');
  expect(rule('.patch-slip-line', true)['white-space']).toBe('nowrap');
  expect(css).toMatch(/\.cutscene\.filming:not\(\[hidden\]\)\) > :is\([^)]*\.patch-slip[,)]/); // anywhere in the hide list
});
