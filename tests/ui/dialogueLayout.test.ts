import { expect, test } from 'vitest';
import { STYLES, cssDepth, ruleHeads } from './css';

// The talk panel's touch layout, pinned in the stylesheet (Node has no layout engine; the numbers were checked in a
// browser at 844x390 with a 21 px bottom safe area): all four replies of a node show without scrolling, and the close
// control never sits over a line or a reply.

const css = STYLES;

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

test('above the compact layout the box is as tall as the talk, up to the screen, so a long one shows whole', () => {
  // The first-time players (2026-12-26): held to the bottom 40%, more than half of the talks were cut at 1280x720.
  const { depth } = cssDepth(css);
  const top = ruleHeads(css, '.dialogue-box').filter((i) => depth[i] === 0);
  expect(top).toHaveLength(1);
  const box = css.slice(top[0], css.indexOf('}', top[0]));
  const m = /max-height: calc\((\d+) \* var\(--vh\) - (\d+)px - var\(--safe-top\) - var\(--safe-bottom\)\);/.exec(box);
  expect(m, 'a cap measured from the screen').not.toBeNull();
  // The tallest talk of every script, its everyday line and four replies in, as measured in a browser (mouse and touch,
  // English and German, the longest translation): what the box needs at each size.
  for (const [w, h, needs] of [[1280, 720, 485], [1024, 768, 457], [390, 844, 744]]) {
    expect((Number(m![1]) / 100) * h - Number(m![2]), `${w}x${h}`).toBeGreaterThanOrEqual(needs);
  }
  // A short talk stays short: nothing gives the box a height of its own.
  expect(box).not.toMatch(/(?:^|[\s;{])(?:min-)?height:/);
  // And one too tall even for the screen scrolls its lines, the replies in reach under them.
  expect(rule('.dialogue-lines')).toMatchObject({ 'min-height': '0', 'overflow-y': 'auto' });
  expect(css.slice(ruleHeads(css, '.dialogue-replies')[0])).toMatch(/^\{\s*flex: none;/);
});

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
  expect(rule('.dialogue-box')['max-height']).toContain('40 * var(--vh)'); // the compact layout's own, the later rule
});

test('on a short phone the compact touch box rises past 40% far enough for three lines over two rows of replies', () => {
  // The owner's phone (2026-12-01): Safari held sideways with its bars, about 320 px tall and a 21 px home bar. The
  // bottom 40% was no taller than the replies and the line showed as a sliver cut through its words.
  const compact = css.slice(css.indexOf('@media (max-height: 500px)'));
  const at = compact.indexOf('.dialogue-touch .dialogue-box {');
  expect(at).toBeGreaterThan(-1);
  const body = compact.slice(at, compact.indexOf('}', at));
  const m = /max-height: max\(calc\(40 \* var\(--vh\) - 6px - var\(--safe-bottom\)\), (\d+)px\)/.exec(body);
  expect(m, 'the 40% rule, with a floor').not.toBeNull();
  const floor = Number(m![1]);
  // The box's own padding and gap, two rows of 32 px replies and their 2 px gap, and three 13 px lines at 1.3.
  const needed = 6 + 6 + 4 + 2 * 32 + 2 + 3 * 13 * 1.3;
  expect(floor).toBeGreaterThanOrEqual(needed);
  // And no more than that with a little room, so it is still the bottom of a phone's view, never most of it.
  expect(floor).toBeLessThanOrEqual(needed + 12);
});

test("in a desktop window as short as a phone's the mouse's replies go in two columns and the box may rise for three lines", () => {
  // The beta's play-test (2026-12-02), 568x320 with the mouse: four replies in one column filled the bottom 40%, and
  // the first line of a talk showed cut off mid-sentence.
  const compact = css.slice(css.indexOf('@media (max-height: 500px)'));
  expect(compact).toContain('.dialogue:not(.dialogue-touch) .dialogue-replies {');
  const r = rule('.dialogue:not(.dialogue-touch) .dialogue-replies');
  expect([r.display, r['grid-template-columns'], r.flex, r.overflow]).toEqual(['grid', '1fr 1fr', 'none', 'visible']);
  const m = /^max\(calc\(40 \* var\(--vh\) - 6px - var\(--safe-bottom\)\), (\d+)px\)$/.exec(rule('.dialogue:not(.dialogue-touch) .dialogue-box')['max-height']);
  expect(m, 'the 40% rule, with a floor').not.toBeNull();
  // The box's padding and gap, two rows of 20 px replies and their 2 px gap, and three 13 px lines at 1.3.
  const needed = 6 + 6 + 4 + 2 * 20 + 2 + 3 * 13 * 1.3;
  expect(Number(m![1])).toBeGreaterThanOrEqual(needed);
  expect(Number(m![1])).toBeLessThanOrEqual(needed + 12);
});

test('the touch box keeps a gutter for the close control, which is 36 px wide and inset 2 px', () => {
  const close = rule('.dialogue-close');
  const gutter = parseFloat(rule('.dialogue-touch .dialogue-box')['padding-right']);
  expect(parseFloat(close.width) + parseFloat(close.right)).toBeLessThanOrEqual(gutter);
  expect(css).not.toMatch(/\.dialogue-touch \.dialogue-lines\s*{/);
});

test('long strings stay inside their boxes: a 16-letter name, a long job, a long reply', () => {
  for (const sel of ['.dialogue-name', '.dialogue-job']) {
    const r = rule(sel);
    expect(r['overflow-wrap'] === 'anywhere' || r['text-overflow'] === 'ellipsis', `${sel} breaks or ellipsises`).toBe(true);
    expect(r['min-width'], `${sel} may shrink`).toBe('0');
  }
  expect(rule('.dialogue-plate')['min-width']).toBe('0');
  expect(rule('.dialogue-plate')['flex-wrap']).toBe('wrap');
  expect(rule('.dialogue-reply')['overflow-wrap']).toBe('anywhere');
  expect(rule('.dialogue-reply-text')['min-width']).toBe('0');
  expect(rule('.dialogue-lines')['overflow-wrap']).toBe('anywhere');
});

test('in touch mode at full size the replies and the close control are 44 px, and the gutter still clears the control', () => {
  const at = css.search(/@media \(min-height: 501px\) \{\s*\.dialogue\.dialogue-touch /);
  expect(at).toBeGreaterThan(-1);
  const block = css.slice(at, css.indexOf('\n}', at));
  const decl = (sel: string, prop: string): number => {
    const head = block.indexOf(`${sel} {`);
    expect(head, sel).toBeGreaterThan(-1);
    const m = new RegExp(`${prop}: ([\\d.]+)px`).exec(block.slice(head, block.indexOf('}', head)));
    return Number(m?.[1]);
  };
  expect(decl('.dialogue.dialogue-touch .dialogue-reply', 'min-height')).toBe(44);
  const close = decl('.dialogue.dialogue-touch .dialogue-close', 'width');
  expect(close).toBe(44);
  expect(decl('.dialogue.dialogue-touch .dialogue-close', 'height')).toBe(44);
  expect(close + parseFloat(rule('.dialogue-close').right)).toBeLessThanOrEqual(decl('.dialogue.dialogue-touch .dialogue-box', 'padding-right'));
});

test("a desktop's Esc hint keeps clear of the first line in the compact layout, where it sits in the box's corner", () => {
  const compact = css.slice(css.indexOf('@media (max-height: 500px)'));
  const foot = compact.slice(compact.indexOf('  .dialogue-foot {'));
  expect(foot.slice(0, foot.indexOf('}'))).toMatch(/position: absolute/);
  // A one-line float clears the hint, so the lines under it run the box's full width (the play-test, 2026-12-02: a
  // gutter down the whole box wrapped a first talk to four lines at 568x320, and the last showed cut through).
  const spacer = rule('.dialogue:not(.dialogue-touch) .dialogue-lines::before');
  expect([spacer.float, spacer.width, spacer.height]).toEqual(['right', '100px', '1.3em']);
  expect(compact).not.toMatch(/\.dialogue:not\(\.dialogue-touch\) \.dialogue-lines \{\s*padding-right/);
});

test('lines that run on are faded at the foot of the box, the sign there is more to scroll', () => {
  const fade = rule('.dialogue-lines.dialogue-more');
  const m = /^linear-gradient\(to bottom, #000 calc\(100% - ([\d.]+)em\), transparent calc\(100% - ([\d.]+)em\)\)$/.exec(fade['mask-image']);
  expect(m, 'a fade from opaque to clear at the foot').not.toBeNull();
  // Taller than a line (1.45 at full size, 1.3 compact), so a box cut cleanly between two lines still shows its last going.
  expect(Number(m![1]) - Number(m![2])).toBeGreaterThan(1.45);
  expect(fade['-webkit-mask-image']).toBe(fade['mask-image']);
});
