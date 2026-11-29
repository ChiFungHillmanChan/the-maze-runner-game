import { expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { CutsceneOverlay, letterboxPx, skipLabel, speakerName, type OverlayFrame } from '../../src/ui/cutscene';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The cutscene overlay's words and sums. The overlay itself only applies a frame to the page, so what it says and how
// tall its bars are is what can be pinned without a browser.

test("speakerName uses the cast's names and yours", () => {
  for (const npc of CAST) expect(speakerName(npc.id, 'Ash')).toBe(npc.name);
  expect(speakerName('you', 'Ash')).toBe('Ash');
  expect(speakerName('you', null)).toBeNull(); // before a name is set, you have none to show
  expect(speakerName(null, 'Ash')).toBeNull(); // a voice with no name (the crowd, the narration) shows none
});

test('skipLabel by mode', () => {
  expect(skipLabel(false)).toBe('Hold Space to skip');
  expect(skipLabel(true)).toBe('Hold Skip');
});

test('letterboxPx is share × height, rounded', () => {
  expect(letterboxPx(1000, 0.12)).toBe(120);
  expect(letterboxPx(375, 0.12)).toBe(45);
  expect(letterboxPx(667, 0.12)).toBe(80); // 80.04
  expect(letterboxPx(1001, 0.12)).toBe(120); // 120.12
  expect(letterboxPx(1005, 0.12)).toBe(121); // 120.6
  expect(letterboxPx(800, 0)).toBe(0);
  expect(letterboxPx(800, -0.2)).toBe(0); // never a negative bar
});

// The overlay itself, on just enough of a DOM to build and drive it (Node has none): elements with a class, text, a
// hidden flag, children, a style and a class list; a document with a window height and a root element's class list.

/** An element's style: properties are plain fields, custom ones too. */
class Style {
  [prop: string]: string | ((k: string, v: string) => void);
  setProperty = (k: string, v: string): void => void (this[k] = v);
}

class El {
  className = '';
  textContent = '';
  hidden = false;
  kids: El[] = [];
  parent: El | null = null;
  readonly style = new Style();
  readonly classes = new Set<string>();
  readonly classList = {
    toggle: (c: string, on?: boolean) => void (on ?? !this.classes.has(c) ? this.classes.add(c) : this.classes.delete(c)),
    remove: (c: string) => void this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
  };
  constructor(readonly ownerDocument: unknown) {}
  setAttribute(): void {}
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
  }
  remove(): void {
    if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this);
    this.parent = null;
  }
  /** The first element below this one with that class, searching down. */
  find(cls: string): El {
    const hit = this.search(cls);
    if (!hit) throw new Error(`no .${cls}`);
    return hit;
  }
  private search(cls: string): El | undefined {
    for (const k of this.kids) {
      const hit = k.className.split(' ').includes(cls) ? k : k.search(cls);
      if (hit) return hit;
    }
    return undefined;
  }
}

const frame = (over: Partial<OverlayFrame> = {}): OverlayFrame => ({ letterbox: 0, line: null, fade: 0, flash: 0, card: null, skip: 0, live: null, filming: true, ...over });

function build(height = 800): { ui: El; root: El; overlay: CutsceneOverlay } {
  const doc: { createElement(): El; defaultView: { innerHeight: number }; documentElement: El } = {
    createElement: () => new El(doc),
    defaultView: { innerHeight: height },
    documentElement: new El(null),
  };
  const ui = new El(doc);
  const overlay = new CutsceneOverlay(ui as unknown as HTMLElement);
  return { ui, root: ui.kids[0], overlay };
}

test('show draws the bars from the frame, and follows them as they move', () => {
  const { root, overlay } = build(800);
  expect(root.hidden).toBe(true); // nothing until a frame comes
  overlay.show(frame({ letterbox: 0.12 }));
  expect(root.hidden).toBe(false);
  expect(root.find('cutscene-bar-top').style.height).toBe('96px');
  expect(root.find('cutscene-bar-bottom').style.height).toBe('96px');
  expect(root.style['--cutscene-bar']).toBe('96px');
  overlay.show(frame({ letterbox: 0.06 })); // mid-ease: drawn as given
  expect(root.find('cutscene-bar-top').style.height).toBe('48px');
  expect(root.style['--cutscene-bar']).toBe('48px');
});

test('a line shows its speaker and text, or the text alone with no speaker', () => {
  const { root, overlay } = build();
  const who = (): El => root.find('cutscene-line').find('cutscene-who');
  const text = (): El => root.find('cutscene-line').find('cutscene-text');
  overlay.show(frame({ line: { who: 'Rook', text: 'Stay inside the gates.' } }));
  expect([root.find('cutscene-line').hidden, who().hidden, who().textContent, text().textContent]).toEqual([false, false, 'Rook', 'Stay inside the gates.']);
  overlay.show(frame({ line: { who: null, text: 'The wind drops.' } }));
  expect([who().hidden, text().textContent]).toEqual([true, 'The wind drops.']);
  overlay.show(frame());
  expect(root.find('cutscene-line').hidden).toBe(true);
});

test('the card shows with its words and clears', () => {
  const { root, overlay } = build();
  const card = (): El => root.find('cutscene-card');
  overlay.show(frame({ card: 'Day one' }));
  expect([card().textContent, card().classes.has('show')]).toEqual(['Day one', true]);
  overlay.show(frame());
  expect(card().classes.has('show')).toBe(false);
});

test('hide puts everything down, and the next show starts clean', () => {
  const { root, overlay } = build();
  overlay.show(frame({ letterbox: 0.12, fade: 1, skip: 0.5, line: { who: 'Rook', text: 'Go.' } }));
  overlay.hide();
  expect(root.hidden).toBe(true);
  expect([root.find('cutscene-bar-top').style.height, root.find('cutscene-fade').style.opacity, root.find('cutscene-line').hidden]).toEqual(['0px', '0', true]);
  overlay.show(frame({ letterbox: 0.12 })); // the same frame again is drawn, not skipped as unchanged
  expect(root.find('cutscene-bar-top').style.height).toBe('96px');
});

test("the skip hint and its ring show only while a scene plays: a play-time say line alone has nothing to skip", () => {
  const { root, overlay } = build();
  const skip = (): El => root.find('cutscene-skip');
  const live = { who: 'Rook', text: 'The cookhouse. Two meals a day.' };
  overlay.show(frame({ live, filming: false }));
  expect([root.hidden, root.find('cutscene-live').hidden]).toEqual([false, false]); // the line is up
  expect([skip().hidden, root.classes.has('filming')]).toEqual([true, false]); // and no hint, no ring
  overlay.show(frame({ live })); // a scene starts under the line
  expect([skip().hidden, root.classes.has('filming')]).toEqual([false, true]);
  overlay.show(frame({ live, filming: false })); // and ends, the line still up
  expect([skip().hidden, root.classes.has('filming')]).toEqual([true, false]);
  overlay.hide();
  overlay.show(frame({ live, filming: false })); // after a hide, the same frame is drawn afresh
  expect([skip().hidden, root.classes.has('filming')]).toEqual([true, false]);
  overlay.hide();
  overlay.show(frame());
  expect([skip().hidden, root.classes.has('filming')]).toEqual([false, true]);
});

test('dispose removes what the constructor added', () => {
  const { ui, root, overlay } = build();
  expect(ui.kids).toEqual([root]);
  overlay.dispose();
  expect(ui.kids).toEqual([]);
});

// Look A, in the stylesheet's text: subtitles and title cards in the serif, a speaker's name in the accent, and the bars
// and veils one true black, so a letterbox bar never shows over a full fade.

/** The declarations of the top-level rules with exactly this selector, later ones over earlier. */
function topRule(selector: string): Record<string, string> {
  const { depth } = cssDepth(STYLES);
  const out: Record<string, string> = {};
  const heads = ruleHeads(STYLES, selector).filter((at) => enclosingBlock(STYLES, depth, at) === null);
  expect(heads.length, `a top-level rule for ${selector}`).toBeGreaterThan(0);
  for (const at of heads) {
    for (const d of STYLES.slice(at + 1, STYLES.indexOf('}', at)).split(';')) {
      const [k, v] = d.split(/:(.+)/).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  return out;
}

test('subtitles and title cards are in the serif, and a speaker is named in the accent', () => {
  expect(topRule('.cutscene-row').font).toMatch(/var\(--font-serif\)$/);
  expect(topRule('.cutscene-card').font).toMatch(/var\(--font-serif\)$/);
  expect(topRule('.cutscene-who').color).toBe('var(--c-accent)');
  // The skip ring fills in the accent.
  expect(topRule('.cutscene-skip-ring').background).toContain('var(--c-accent)');
});

test('the letterbox bars and the veils are the same black, from tokens', () => {
  expect(topRule('.cutscene-bar').background).toBe('var(--c-letterbox)');
  expect(topRule('.cutscene-fade').background).toBe('var(--c-veil)');
  expect(topRule('.cutscene-handback').background).toBe('var(--c-veil)');
  expect(topRule('.fade').background).toBe('var(--c-veil)');
  const token = (name: string): string | undefined => new RegExp(`${name}: ([^;]+);`).exec(STYLES)?.[1];
  expect(token('--c-letterbox')).toBe('#000');
  expect(token('--c-veil')).toBe('#000');
});

test('a long subtitle, card or caption wraps inside the screen', () => {
  for (const sel of ['.cutscene-row', '.cutscene-card', '.fade-caption']) expect(topRule(sel)['overflow-wrap'], sel).toBe('anywhere');
  expect(topRule('.cutscene-row')['max-width']).toBe('min(820px, 100%)');
});
