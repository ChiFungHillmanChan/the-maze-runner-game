import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock, filmedAway, ruleHeads } from './css';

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
  // The rule that takes the crosshair away in a scene (with the rest of the HUD, BS-2 and R24), whatever its exact selector.
  const crosshair = [...STYLES.matchAll(/^\.game-ui:has\(> \.cutscene[^\n]*\.crosshair[^\n]* \{/gm)];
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
  expect(filmedAway()).toContain('crosshair');
  // `.cutscene-skip` is a flex box, which would show through the bare `hidden` attribute.
  const heads = ruleHeads(STYLES, '.cutscene-skip[hidden]');
  expect(heads).toHaveLength(1);
  expect(enclosingBlock(STYLES, depth, heads[0])).toBeNull();
  expect(STYLES.slice(heads[0], STYLES.indexOf('}', heads[0]))).toMatch(/display: none/);
});

test('while a scene films the whole HUD is put away, in either view, so nothing of play lies on the film; a say line in play keeps it (BS-2, R24)', () => {
  // The HUD's parts and the overlay are all the run UI's own children (Hud, GunHud, MiniMap, TaskHud and CutsceneOverlay
  // build into GameUi's root: hud.test.ts holds each of the HUD's against this list). Only a scene's frame sets
  // `filming` (cutscene.test.ts), and the overlay hides when the scene is over: every part is back as it was.
  const away = filmedAway();
  // The crosshair and the gun's ring, count and label; the compass; the clock chip, the Today card, the pin, the duty
  // chip and the task panel; the pages count and the mini map; the story's meter (the lantern's Oil, below) and the Use
  // prompt; the hide meter, the crouch chip, the stamina bar and the items chip; the toast; the dev's patch slip; the
  // Husks' plates and the call ring (beta stage 06); the delete tool's HUD (beta stage 10); the day sleep's veil (beta 15d).
  expect([...away].sort()).toEqual(['call-ring', 'crosshair', 'cut-plate', 'day-sleep', 'gun-hud', 'hud-bottom', 'hud-compass', 'hud-prompt-group', 'hud-stack-tl', 'hud-stack-tr', 'husk-plates', 'patch-slip', 'toast', 'tool-hud']);
  // One rule, its head exactly this, at every size, not only a phone's.
  const head = `.game-ui:has(> .cutscene.filming:not([hidden])) > :is(${away.map((c) => `.${c}`).join(', ')})`;
  expect(head).toBe('.game-ui:has(> .cutscene.filming:not([hidden])) > :is(.crosshair, .gun-hud, .hud-compass, .hud-stack-tl, .hud-stack-tr, .hud-prompt-group, .hud-bottom, .toast, .patch-slip, .husk-plates, .call-ring, .tool-hud, .cut-plate, .day-sleep)');
  const heads = ruleHeads(STYLES, head);
  expect(heads).toHaveLength(1);
  expect(enclosingBlock(STYLES, depth, heads[0])).toBeNull();
  // The scene's own stay: its overlay (the bars, the lines, the skip hint) and the touch layer, which shows Skip alone.
  // And the dev's caption, which a scene's say lines as the dev speak through (beta stage 03).
  for (const kept of ['cutscene', 'touch', 'cutscene-skip', 'cutscene-handback', 'name-tags', 'dev-caption', 'dev-system']) expect(away).not.toContain(kept);
  // Not the looser `.cutscene:not([hidden])`: a line said in play must not take the HUD away.
  expect(STYLES).not.toMatch(/\.cutscene:not\(\[hidden\]\)\) >/);
  // No other rule takes a HUD part away on `filming`: this one says it all.
  expect([...STYLES.matchAll(/\.cutscene\.filming/g)]).toHaveLength(1);
});

test("the day-sleep veil's line sits in the middle, clear of the Get up prompt at the foot (it ran under it)", () => {
  const at = STYLES.indexOf('.day-sleep {');
  const rule = STYLES.slice(at, STYLES.indexOf('}', at));
  expect(rule).toContain('align-items: center;');
  expect(rule).not.toMatch(/padding-bottom/);
});

test("a line said in play: the HUD's bottom group rises over the subtitle rows, or by touch steps aside (the items ran under Rook's line)", () => {
  const ruleOf = (sel: string): string => {
    const at = STYLES.indexOf(sel);
    expect(at, sel).toBeGreaterThan(-1);
    return STYLES.slice(at, STYLES.indexOf('}', at));
  };
  const line = ':has(> .cutscene:not(.filming):not([hidden]) .cutscene-row:not([hidden])) .hud-bottom {';
  expect(ruleOf(`.game-ui:not(.touch-mode)${line}`)).toMatch(/bottom: calc\(max\(var\(--cutscene-subs, 0px\), 52px\) \+ var\(--s-2\)\);/);
  // By touch it would rise onto the buttons in the corner (it sat on Lantern at 568x320).
  expect(ruleOf(`.game-ui.touch-mode${line}`)).toContain('visibility: hidden;');
});
