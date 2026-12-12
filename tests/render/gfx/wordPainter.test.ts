import { describe, expect, it, vi } from 'vitest';
import { DESIGN_H, DESIGN_W, NO_CANVAS, WordPainter, type Page, type WordsEnv } from '../../../src/render/gfx/wordPainter';

/**
 * A canvas whose context records every `fillText`, with a measure of half an em a letter. Any other context method is a
 * no-op, so the painter is held to the plain fills, strokes and paths it is allowed (no gradients, no patterns).
 */
function fakeEnv() {
  const texts: { text: string; x: number; y: number; px: number }[] = [];
  let done: ((yes: boolean) => void) | null = null,
    timer: (() => void) | null = null;
  const ctx: Record<string, unknown> = { font: '' };
  const px = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(ctx.font))?.[1] ?? 10);
  const rec = new Proxy(ctx, {
    get: (t, k) =>
      k in t
        ? t[k as string]
        : k === 'measureText'
          ? (s: string) => ({ width: s.length * px() * 0.5 })
          : k === 'fillText'
            ? (s: string, x: number, y: number) => void texts.push({ text: s, x, y, px: px() })
            : () => {},
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  const env: WordsEnv = {
    canvas: (w, h) => ({ width: w, height: h, getContext: () => rec }) as unknown as HTMLCanvasElement,
    fonts: () => new Promise((ok, no) => void (done = (yes) => (yes ? ok(undefined) : no(new Error('no font'))))),
    after: (_ms, fn) => void (timer = fn),
  };
  return { env, texts, fontsIn: () => done?.(true), fontsFail: () => done?.(false), waitOut: () => timer?.() };
}
const settle = (): Promise<void> => new Promise((go) => setTimeout(go, 0));

const line = (text: string, em = 20) => ({ text, em });
const sheet = (...texts: string[]) => ({ x: 0, y: 0, w: 300, h: 200, tone: '#eee', lines: texts.map((t) => line(t)) });
const page = (b = 'b'): Page => ({
  sheets: [sheet('a', b), { ...sheet('c'), x: 320 }],
  marks: [{ text: 'M', x: 50, y: 50, em: 30, ink: '#000' }],
});

describe('WordPainter', () => {
  it('lays pages out in 1024 x 512 design px', () => {
    expect([DESIGN_W, DESIGN_H]).toEqual([1024, 512]);
    expect(new WordPainter(0.5, NO_CANVAS).size).toEqual({ w: 512, h: 256 });
  });

  it('without a canvas it records the words it would paint, and its texture is a plain one', () => {
    const p = new WordPainter(1, NO_CANVAS);
    p.show(page());
    expect(p.painted).toEqual(['a', 'b', 'c', 'M']);
    expect(p.paints).toBe(1);
    expect((p.texture as { isDataTexture?: boolean }).isDataTexture).toBe(true);
  });

  it('the same page again paints nothing; a changed page repaints', () => {
    const p = new WordPainter(1, NO_CANVAS);
    p.show(page());
    p.show(page());
    expect(p.paints).toBe(1);
    p.show(page('changed'));
    expect(p.paints).toBe(2);
    expect(p.painted).toEqual(['a', 'changed', 'c', 'M']);
  });

  it('before the fonts are in, the papers but no words; with them, the words', async () => {
    const f = fakeEnv();
    const p = new WordPainter(1, f.env);
    p.show(page());
    expect(f.texts).toHaveLength(0);
    expect(p.paints).toBe(0);
    f.fontsIn();
    await settle();
    expect(f.texts.map((t) => t.text)).toEqual(['a', 'b', 'c', 'M']);
    expect(p.paints).toBe(1);
  });

  it('a font that never comes: the fallback paints the words at the wait\'s end; the font landing late paints them again', async () => {
    const f = fakeEnv();
    const p = new WordPainter(1, f.env);
    p.show(page());
    f.waitOut();
    expect(p.paints).toBe(1);
    expect(f.texts.length).toBeGreaterThan(0);
    f.fontsIn();
    await settle();
    expect(p.paints).toBe(2);

    const g = fakeEnv();
    const q = new WordPainter(1, g.env);
    q.show(page());
    g.fontsFail();
    await settle();
    expect(q.paints).toBe(1);
    expect(g.texts.length).toBeGreaterThan(0);
  });

  it("a page whose own letters were not in (Polish, Russian…) is painted again once they are, and only once", async () => {
    const f = fakeEnv();
    const asked: string[] = [];
    let missing = true;
    const env: WordsEnv = { ...f.env, forText: (text) => (asked.push(text), Promise.resolve(missing && !(missing = false))) };
    const p = new WordPainter(1, env);
    p.show(page());
    f.fontsIn();
    await settle();
    expect(p.paints).toBe(2); // the paint with words, then again once the letters' faces were in
    expect(asked).toEqual(['a b c M']); // the repaint does not ask again: no loop
    await settle();
    expect(p.paints).toBe(2);
    p.show(page());
    expect(p.paints).toBe(2);
    p.show(page('ł'));
    await settle();
    expect(asked).toEqual(['a b c M', 'a ł c M']);
    expect(p.paints).toBe(3); // its letters were in by then: one paint, no repaint
  });

  it('a font call that throws at once is a font that failed: the painter builds and paints in the fallback face', async () => {
    const f = fakeEnv();
    const env: WordsEnv = { ...f.env, fonts: () => { throw new Error('no document.fonts'); } };
    let p!: WordPainter;
    expect(() => { p = new WordPainter(1, env); }).not.toThrow();
    p.show(page());
    await settle();
    // The same place a rejected load ends: the fallback face, the words painted once, a late landing nothing to wait for.
    expect(p.paints).toBe(1);
    expect(f.texts.length).toBeGreaterThan(0);
    expect((p as unknown as { state: string }).state).toBe('fallback');
  });

  it('long lines wrap to the sheet and shrink together until they fit, never past its edges', async () => {
    const f = fakeEnv();
    const p = new WordPainter(1, f.env);
    f.fontsIn();
    p.show({
      sheets: [
        {
          x: 0,
          y: 0,
          w: 200,
          h: 120,
          pad: 10,
          tone: '#eee',
          lines: [{ text: 'Runners run. Your zone is on the Chart House board.', em: 28 }],
        },
      ],
    });
    await settle();
    expect(f.texts.length).toBeGreaterThan(1);
    const sizes = new Set(f.texts.map((t) => t.px));
    expect(sizes.size).toBe(1);
    expect([...sizes][0]).toBeLessThanOrEqual(28);
    for (const t of f.texts) {
      expect(t.x).toBeGreaterThanOrEqual(10);
      expect(t.x + t.text.length * t.px * 0.5).toBeLessThanOrEqual(190);
      expect(t.y).toBeLessThanOrEqual(110);
    }
  });

  it('splits an unbroken name within the margins without dropping letters', async () => {
    const f = fakeEnv();
    const p = new WordPainter(1, f.env);
    const name = 'VeryLongRosterNameWithNoBreaks';
    p.show({ sheets: [{ ...sheet(name), pad: 10, w: 120 }] });
    f.fontsIn();
    await settle();
    expect(f.texts.map((row) => row.text).join('')).toBe(name);
    for (const row of f.texts) expect(row.x + row.text.length * row.px * 0.5).toBeLessThanOrEqual(110);
  });

  it('Low halves the canvas: a new texture, the old one freed, the words painted again', async () => {
    const f = fakeEnv();
    const p = new WordPainter(1, f.env);
    f.fontsIn();
    p.show(page());
    await settle();
    const old = p.texture;
    const freed = vi.fn();
    old.addEventListener('dispose', freed);
    const before = p.paints;
    expect(p.setScale(0.5)).toBe(true);
    expect(p.size).toEqual({ w: 512, h: 256 });
    expect(freed).toHaveBeenCalledTimes(1);
    expect(p.texture).not.toBe(old);
    expect(p.paints).toBe(before + 1);
    expect(p.setScale(0.5)).toBe(false);
  });

  it('with no canvas, setScale swaps its plain texture for a new one, frees the old and records the words again', () => {
    const p = new WordPainter(1, NO_CANVAS);
    p.show(page());
    const old = p.texture;
    const freed = vi.fn();
    old.addEventListener('dispose', freed);
    expect(p.setScale(0.5)).toBe(true);
    expect(p.texture).not.toBe(old);
    expect(freed).toHaveBeenCalledTimes(1);
    expect(p.size).toEqual({ w: 512, h: 256 });
    expect(p.paints).toBe(2);
    expect(p.painted).toEqual(['a', 'b', 'c', 'M']);
    expect(p.setScale(0.5)).toBe(false);
  });

  it('disposed, a font landing later paints nothing', async () => {
    const f = fakeEnv();
    const p = new WordPainter(1, f.env);
    p.show(page());
    p.dispose();
    f.fontsIn();
    await settle();
    expect(f.texts).toHaveLength(0);
    expect(p.paints).toBe(0);
  });
});
