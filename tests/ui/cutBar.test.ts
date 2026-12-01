import { expect, test } from 'vitest';
import { cutBar } from '../../src/ui/cutBar';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The `_cut/` bar (beta 15b): Recycle Bin's ceiling bar (ui/endingFx) and Release's sky bar (ui/endingScreens) are one
// piece with one look, the dev's plate; each screen keeps only where it stands.

class El {
  className = '';
  hidden = false;
  kids: El[] = [];
  appendChild(k: El): El {
    this.kids.push(k);
    return k;
  }
  append(...ks: El[]): void {
    this.kids.push(...ks);
  }
}
const doc = { createElement: () => new El() } as unknown as Document;

test('cutBar: the plate with its place class, its label over a track, and the fill in the track', () => {
  const b = cutBar(doc, 'endfx-bar') as unknown as { root: El; label: El; fill: El };
  expect(b.root.className).toBe('cut-bar endfx-bar');
  expect(b.root.kids.map((k) => k.className)).toEqual(['cut-bar-label', 'cut-bar-track']);
  expect(b.label).toBe(b.root.kids[0]);
  expect(b.root.kids[1].kids).toEqual([b.fill]);
  expect(b.fill.className).toBe('cut-bar-fill');
  expect((cutBar(doc) as unknown as { root: El }).root.className).toBe('cut-bar'); // placed by its screen's own box
});

const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);
const top = (sel: string): string[] => ruleHeads(css, sel).filter((at) => enclosingBlock(css, depth, at) === null)
  .map((at) => css.slice(at + 1, css.indexOf('}', at)));

test("one look: the plate's paint is the shared rule's alone; each screen's rule only places it", () => {
  const look = top('.cut-bar').join('');
  for (const k of ['background: var(--c-dev-bg)', 'font: 500 var(--dev-caption-size)/1.3 var(--font-dev)', 'text-align: center']) expect(look).toContain(k);
  expect(top('.cut-bar-fill').join('')).toContain('background: var(--c-dev-pink)');
  for (const place of ['.endfx-bar', '.es-cutbar']) {
    const own = top(place).join('');
    expect(own, place).not.toMatch(/background|font|color|padding|text-align/);
  }
  for (const gone of ['.endfx-bar-label', '.endfx-bar-track', '.endfx-bar-fill', '.es-cutbar-label']) expect(top(gone), gone).toEqual([]);
});
