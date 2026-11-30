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

test("in the compact layout the pen's journal drops its tabs (every one but Map is shut while drawing), so the side column fits at 568 x 320", () => {
  const COMPACT = '@media (max-height: 500px)';
  const inCompact = (selector: string) => ruleHeads(STYLES, selector).filter((at) => enclosingBlock(STYLES, depth, at) === COMPACT);
  // The compact layout stands the tabs in the side column, beside the map.
  expect(inCompact('.journal-tabs')).toHaveLength(1);
  const drawing = inCompact('.journal.drawing .journal-tabs');
  expect(drawing).toHaveLength(1);
  expect(STYLES.slice(drawing[0], STYLES.indexOf('}', drawing[0]))).toMatch(/display: none/);
  // On a taller screen the tabs stay, greyed, while the pen is on the map.
  expect(ruleHeads(STYLES, '.journal.drawing .journal-tabs').filter((at) => enclosingBlock(STYLES, depth, at) !== COMPACT)).toEqual([]);
});

test("the crosshair goes only while a scene plays, not under a play-time say line, and a hidden skip hint is not drawn", () => {
  // The overlay is up for a say line too (ui/cutscene); only a scene's frame sets `filming` on it.
  expect(STYLES).toMatch(/^\.game-ui:has\(> \.cutscene\.filming:not\(\[hidden\]\)\) > \.crosshair \{\s*display: none;/m);
  // `.cutscene-skip` is a flex box, which would show through the bare `hidden` attribute.
  const heads = ruleHeads(STYLES, '.cutscene-skip[hidden]');
  expect(heads).toHaveLength(1);
  expect(enclosingBlock(STYLES, depth, heads[0])).toBeNull();
  expect(STYLES.slice(heads[0], STYLES.indexOf('}', heads[0]))).toMatch(/display: none/);
});

test("while a scene films the top-left stack is put away, so the bar cuts no Today card or pin in half; a say line in play keeps it (BS-2)", () => {
  // The clock chip, the Today card, the pin and the chips under them are that stack's children (hud.test.ts), and the
  // stack and the overlay are both the run UI's own children (Hud and CutsceneOverlay build into GameUi's root). Only a
  // scene's frame sets `filming` (cutscene.test.ts), and the overlay hides when the scene is over: the stack is back.
  const heads = ruleHeads(STYLES, '.game-ui:has(> .cutscene.filming:not([hidden])) > .hud-stack-tl');
  expect(heads).toHaveLength(1);
  expect(enclosingBlock(STYLES, depth, heads[0])).toBeNull(); // at every size, not only a phone's
  expect(STYLES.slice(heads[0], STYLES.indexOf('}', heads[0]))).toMatch(/display: none/);
  // Not the looser `.cutscene:not([hidden])`: a line said in play must not take the card away.
  expect(STYLES).not.toMatch(/\.cutscene:not\(\[hidden\]\)\) > \.hud-stack/);
});
