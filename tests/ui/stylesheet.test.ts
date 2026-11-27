import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The stylesheet as a whole: every block it opens it closes, so a rule never lands inside a media query by accident
// (a lost brace once put every cutscene rule after it under `max-height: 500px`, so on a tablet a scene could not be
// skipped by touch), and the rules that must hold at every size sit at the top level.

const { depth, unclosed, stray } = cssDepth(STYLES);

test("styles.css's braces balance, outside comments and strings", () => {
  expect(stray, 'closing braces with no block open').toBe(0);
  expect(unclosed, 'blocks still open at the end of the sheet').toBe(0);
  // The counter itself: a brace in a comment or a string is no block.
  expect(cssDepth('/* { */ a { content: "}"; } b {}')).toMatchObject({ unclosed: 0, stray: 0 });
  expect(cssDepth("@media (x) { a { content: '{'; }")).toMatchObject({ unclosed: 1, stray: 0 });
});

test("the cutscene player's scene rules sit at the top level, at every screen size, not inside a media query", () => {
  const SCENE_RULES = [
    '.cutscene-skip',
    '.touch-skip',
    '.touch.touch-filming > :not(.touch-skip)',
    '.touch.touch-filming > .touch-skip',
    '.touch.touch-filming > .touch-skip.down',
    '.cutscene-handback',
  ];
  for (const selector of SCENE_RULES) {
    const heads = ruleHeads(STYLES, selector);
    expect(heads.length, `a rule for ${selector}`).toBeGreaterThan(0);
    for (const at of heads) expect(enclosingBlock(STYLES, depth, at), `${selector} at the top level`).toBeNull();
  }
  // The crosshair's rule in a scene, whatever its exact selector.
  const crosshair = [...STYLES.matchAll(/^\.game-ui:has\(> \.cutscene[^\n]*\.crosshair \{/gm)];
  expect(crosshair).toHaveLength(1);
  expect(enclosingBlock(STYLES, depth, crosshair[0].index), 'the crosshair rule at the top level').toBeNull();
});
