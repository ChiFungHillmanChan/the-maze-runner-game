import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The talk panel's touch layout, pinned in the stylesheet (Node has no layout engine; the numbers were checked in a
// browser at 844x390 with a 21 px bottom safe area): all four replies of a node show without scrolling, and the close
// control never sits over a line or a reply.

const css = readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');

/** The declarations of every rule with exactly this selector, at any depth, later ones over earlier. */
function rule(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = new RegExp(`^ *${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{`, 'gm');
  let found = 0;
  for (const m of css.matchAll(head)) {
    found++;
    const body = css.slice(m.index + m[0].length, css.indexOf('}', m.index));
    for (const d of body.split(';')) {
      const [k, v] = d.split(/:(.+)/).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  expect(found, `a rule for ${selector}`).toBeGreaterThan(0);
  return out;
}

test('in the compact touch layout the replies are two columns that never scroll, so all four show', () => {
  const compact = css.slice(css.indexOf('@media (max-height: 500px)'));
  expect(compact).toContain('.dialogue-touch .dialogue-replies {');
  const r = rule('.dialogue-touch .dialogue-replies');
  expect(r.display).toBe('grid');
  expect(r['grid-template-columns']).toBe('1fr 1fr');
  expect(r.overflow).toBe('visible');
  expect(r.flex).toBe('none');
  // The lines are what gives way, and they scroll.
  expect(rule('.dialogue-lines')['overflow-y']).toBe('auto');
  // A thumb's row, and the bottom 40% rule, still hold.
  expect(rule('.dialogue-touch .dialogue-reply')['min-height']).toBe('32px');
  expect(rule('.dialogue-box')['max-height']).toContain('40 * var(--vh)');
});

test('the touch box keeps a gutter for the close control, which is 36 px wide and inset 2 px', () => {
  const close = rule('.dialogue-close');
  const gutter = parseFloat(rule('.dialogue-touch .dialogue-box')['padding-right']);
  expect(parseFloat(close.width) + parseFloat(close.right)).toBeLessThanOrEqual(gutter);
  expect(css).not.toMatch(/\.dialogue-touch \.dialogue-lines\s*{/);
});
