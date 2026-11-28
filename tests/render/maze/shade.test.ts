import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { SECTORS } from '../../../src/core/sectors';
import { MAZE_SETS } from '../../../src/render/gfx/paint/mazeSets';
import { skyAt, type Sky } from '../../../src/render/sky';
import {
  DAY_BOUNCE, DUSK_FOG_LUMA, PLACE_BLEND, SHADE_DAY, SHADE_HUE, SHADE_LOW, SHADE_NIGHT, STONE_CAST, STONE_GAIN, corridorFog, lowSun, mistShare, placeShare, shadeOf, stoneTint,
  type Rgb, type Shade,
} from '../../../src/render/maze/pure/shade';

const D = Math.PI / 180;
const sky = (deg: number, night = 0, isMoon = false): Sky => ({
  ...skyAt({ day: 1, phase: 'day', t: 300 }), sunDir: { x: Math.cos(deg * D), y: Math.sin(deg * D), z: 0 }, night, isMoon,
});
const blank = (): Shade => ({ visMin: 0, bounce: [0, 0, 0], wet: 0, mist: 0, mistHeight: 0, mistColor: [0, 0, 0], sheets: 0, sheetColor: [0, 0, 0] });
const hex = (h: number): number[] => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const lin = (b: number): number => { const c = b / 255; return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4); };
const linOf = (h: number): Rgb => { const [r, g, b] = hex(h); return [lin(r), lin(g), lin(b)]; };
const luma = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const numbers = (s: Shade): number[] => [s.visMin, ...s.bounce, s.wet, s.mist, s.mistHeight, ...s.mistColor, s.sheets, ...s.sheetColor];

describe('the shade of the canyon', () => {
  test('the anchors, at a high sun, a low sun and the night', () => {
    const o = shadeOf(sky(60), blank()); expect(o.visMin).toBeCloseTo(0.3); expect(o.mist).toBe(0); expect(o.wet).toBe(0);
    const d = shadeOf(sky(5), blank()); expect(d.visMin).toBeCloseTo(0.22); expect(d.mist).toBeCloseTo(0.22); expect(d.mistHeight).toBeCloseTo(0.8); expect(d.sheets).toBeCloseTo(0.4);
    const n = shadeOf(sky(46, 1, true), blank()); expect(n.visMin).toBeCloseTo(0.35); expect(n.mist).toBeCloseTo(0.025); expect(n.wet).toBeCloseTo(0.6);
  });

  test('the three anchors hold the mockup\'s colours, in linear light', () => {
    expect(SHADE_DAY.bounce).toEqual(linOf(DAY_BOUNCE));
    expect(SHADE_LOW.bounce).toEqual(linOf(0x1c1c2a));
    expect(SHADE_NIGHT.bounce).toEqual(linOf(0x06080e));
    expect(SHADE_DAY.mistColor).toEqual(linOf(0xb4c2cc));
    expect(SHADE_LOW.sheetColor).toEqual(linOf(0x4a5068));
    expect(SHADE_NIGHT.sheetColor).toEqual(linOf(0x1c2638));
    expect([SHADE_DAY.mistHeight, SHADE_LOW.wet, SHADE_NIGHT.mistHeight, SHADE_NIGHT.sheets]).toEqual([3, 0.35, 1.8, 0.18]);
  });

  test('the afternoon\'s bounce is the mockup\'s 0x5c5a56 at 2.7 times in linear light, and its visMin the mockup\'s 0.3', () => {
    // Calibrated on the composed corridor's afternoon (stage 3 Task 11): at 2.7 the corridor view on High measures a mean
    // luma 6 to 9 % under the mockup's, the wall in deep shade 0 to 4 % under, and nothing more than 8 % over. 2.6 left the
    // mean 10 % under in one of the two frames High settles on; a higher visMin darkens the walls.
    expect(DAY_BOUNCE).toBe(0x928f89);
    const mockup = linOf(0x5c5a56);
    for (let c = 0; c < 3; c++) expect(SHADE_DAY.bounce[c] / mockup[c]).toBeCloseTo(2.7, 1);
    expect(luma(SHADE_DAY.bounce) / luma(mockup)).toBeCloseTo(2.7, 1);
    // Its hue is the mockup's warm grey: red over green over blue, as 0x5c5a56's.
    expect(SHADE_DAY.bounce[0]).toBeGreaterThan(SHADE_DAY.bounce[1]); expect(SHADE_DAY.bounce[1]).toBeGreaterThan(SHADE_DAY.bounce[2]);
    expect(SHADE_DAY.visMin).toBe(0.3);
  });

  test('it is written into the object given and allocates nothing', () => {
    const o = blank(), b = o.bounce, m = o.mistColor, s = o.sheetColor;
    expect(shadeOf(sky(20), o)).toBe(o);
    expect(o.bounce).toBe(b); expect(o.mistColor).toBe(m); expect(o.sheetColor).toBe(s);
  });

  test('the anchors are not written to by shadeOf', () => {
    const before = [SHADE_DAY, SHADE_LOW, SHADE_NIGHT].map(numbers);
    const o = blank();
    for (let a = -10; a <= 90; a += 5) shadeOf(sky(a, a > 40 ? 0.5 : 0), o);
    expect([SHADE_DAY, SHADE_LOW, SHADE_NIGHT].map(numbers)).toEqual(before);
  });

  test('mist rises as the sun falls from 30° to 8°, and never jumps', () => {
    let last = -1;
    for (let a = 30; a >= 8; a -= 0.5) { const l = lowSun(sky(a)); expect(l).toBeGreaterThanOrEqual(last); last = l; }
    expect(lowSun(sky(30))).toBeCloseTo(0, 9); expect(lowSun(sky(45))).toBe(0); expect(lowSun(sky(8))).toBe(1); expect(lowSun(sky(-5))).toBe(1);
    expect(lowSun(sky(19))).toBeCloseTo(0.5, 6);
    for (let a = -5; a < 60; a += 0.5) {
      expect(Math.abs(shadeOf(sky(a), blank()).mist - shadeOf(sky(a + 0.5), blank()).mist), `${a}°`).toBeLessThan(0.01);
      expect(Math.abs(shadeOf(sky(a), blank()).visMin - shadeOf(sky(a + 0.5), blank()).visMin), `${a}°`).toBeLessThan(0.01);
    }
  });

  test('the moon is never a low sun', () => {
    for (const a of [2, 5, 10, 46]) expect(lowSun(sky(a, 1, true))).toBe(0);
  });

  test('a Sky with no light direction gives finite numbers', () => {
    const bad: Sky[] = [
      { ...sky(5), sunDir: { x: 0, y: 0, z: 0 } },
      { ...sky(5), sunDir: { x: NaN, y: NaN, z: NaN } },
      { ...sky(5), sunDir: { x: 0, y: Infinity, z: 0 } },
      { ...sky(5), night: NaN },
    ];
    for (const s of bad) {
      expect(Number.isFinite(lowSun(s))).toBe(true);
      expect(numbers(shadeOf(s, blank())).every(Number.isFinite)).toBe(true);
      expect(corridorFog(s, [0, 0, 0]).every(Number.isFinite)).toBe(true);
    }
  });

  test('it is a function of the Sky and nothing else: the same Sky gives the same shade, whatever came before', () => {
    const a = blank(), b = blank();
    shadeOf(sky(5, 1, true), b); shadeOf(sky(60), b);   // history in b must not matter
    shadeOf(sky(60), a);
    expect(numbers(b)).toEqual(numbers(a));
    const fresh = { ...sky(12), sunColor: 0x123456, fogColor: 0x654321, ambient: 9, exposure: 3 };
    expect(numbers(shadeOf(fresh, blank()))).toEqual(numbers(shadeOf(sky(12), blank())));
  });

  test('the night is no brighter than the day for the same stone: darker bounce, thinner mist', () => {
    const day = shadeOf(sky(60), blank()), night = shadeOf(sky(60, 1, true), blank());
    expect(luma(night.bounce)).toBeLessThan(luma(day.bounce));
    for (let n = 0; n <= 1; n += 0.1) expect(luma(shadeOf(sky(60, n), blank()).bounce)).toBeLessThanOrEqual(luma(day.bounce) + 1e-12);
    for (let a = 8; a <= 60; a += 4) for (const night of [0.25, 0.75, 1]) {
      expect(luma(shadeOf(sky(a, night, night === 1), blank()).bounce), `${a}° night ${night}`).toBeLessThanOrEqual(luma(shadeOf(sky(a), blank()).bounce) + 1e-12);
    }
  });

  test('every field blends between its anchors and never leaves them', () => {
    for (let a = -10; a <= 90; a += 3) for (const n of [0, 0.3, 1]) {
      const s = shadeOf(sky(a, n), blank());
      const all = [SHADE_DAY, SHADE_LOW, SHADE_NIGHT];
      const within = (f: (x: Shade) => number): boolean => f(s) >= Math.min(...all.map(f)) - 1e-12 && f(s) <= Math.max(...all.map(f)) + 1e-12;
      expect(within((x) => x.visMin) && within((x) => x.wet) && within((x) => x.mist) && within((x) => x.mistHeight) && within((x) => x.sheets), `${a}° ${n}`).toBe(true);
      for (let c = 0; c < 3; c++) expect(within((x) => x.bounce[c]) && within((x) => x.mistColor[c]) && within((x) => x.sheetColor[c])).toBe(true);
    }
  });
});

describe('the stone shader\'s mist', () => {
  test('the mist a stone 20 m off at the floor takes at dusk, from an eye 1.7 m up', () => {
    expect(mistShare(0.22, 0.8, 1.7, 0, 20)).toBeCloseTo(0.8385, 3);
    expect(mistShare(0.22, 0.8, 1.7, 1.7, 20)).toBeCloseTo(1 - Math.exp(-0.22 * 20 * Math.exp(-1.7 / 0.8)), 6);   // level with the eye
    expect(mistShare(0, 3, 1.7, 0, 20)).toBe(0);
  });

  test('it grows with distance and density, stays within 0..1, and thins with height above the eye', () => {
    let last = 0;
    for (let d = 0; d <= 60; d += 2) { const m = mistShare(0.22, 0.8, 1.7, 0, d); expect(m).toBeGreaterThanOrEqual(last); expect(m).toBeLessThanOrEqual(1); last = m; }
    expect(mistShare(0.22, 0.8, 1.7, 0, 0)).toBe(0);
    expect(mistShare(0.4, 0.8, 1.7, 0, 20)).toBeGreaterThan(mistShare(0.2, 0.8, 1.7, 0, 20));
    expect(mistShare(0.22, 0.8, 1.7, 10, 20)).toBeLessThan(mistShare(0.22, 0.8, 1.7, 0, 20));
  });

  test('it has no seam where the stone is level with the eye, and no NaN on a zero height or a bad number', () => {
    const at = (y: number): number => mistShare(0.22, 0.8, 1.7, y, 20);
    // The stone shader takes the eye's own density inside 2 cm of level, as the mockup does: a step under 0.006 (the worst is 0.0046).
    expect(Math.abs(at(1.7 + 0.0199) - at(1.7 + 0.0201))).toBeLessThan(0.006);
    expect(Math.abs(at(1.7 - 0.0199) - at(1.7 - 0.0201))).toBeLessThan(0.006);
    expect(Number.isFinite(mistShare(0.22, 0, 1.7, 0, 20))).toBe(true);
    expect(mistShare(0.22, 0.8, 1.7, 0, NaN)).toBe(0);
    expect(mistShare(NaN, 0.8, 1.7, 0, 20)).toBe(0);
    expect(mistShare(0.22, 0.8, 1.7, 0, -5)).toBe(0);
  });
});

describe('the zone\'s tint', () => {
  /** The wall set's mean colour in linear light, and a tinted wall's: what a zone's wall is on average. */
  const WALL = MAZE_SETS.mazewall.flat.slice(0, 3).map(lin) as Rgb;
  const wallOf = (t: Rgb): Rgb => [t[0] * WALL[0], t[1] * WALL[1], t[2] * WALL[2]];
  const sat = (c: readonly number[]): number => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
  const hue = (c: readonly number[]): number => {
    const [r, g, b] = c, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
    return ((h * 60) + 360) % 360;
  };
  const order = (c: readonly number[]): number[] => [0, 1, 2].sort((i, j) => c[j] - c[i]);

  test('a zone\'s tint is a partial cast on grey stone: STONE_CAST of its colour at luma 1, times STONE_GAIN (M11 as amended)', () => {
    expect(STONE_CAST).toBe(0.4);
    expect(STONE_GAIN).toBeGreaterThanOrEqual(0.6);
    for (const z of SECTORS) {
      const t = stoneTint(z.wallColor, [0, 0, 0]), c = linOf(z.wallColor), L = luma(c);
      for (let k = 0; k < 3; k++) expect(t[k], z.name).toBeCloseTo(STONE_GAIN * (1 - STONE_CAST + STONE_CAST * (c[k] / L)), 10);
      expect(luma(t), z.name).toBeCloseTo(STONE_GAIN, 10); // the cast is all hue: every zone's tint is as bright
    }
  });

  test('no zone\'s mean wall is under 0.18 in linear luma, nor brighter than the untinted stone, nor saturated past 0.6', () => {
    for (const z of SECTORS) {
      const w = wallOf(stoneTint(z.wallColor, [0, 0, 0]));
      expect(luma(w), z.name).toBeGreaterThanOrEqual(0.18);
      expect(luma(w), z.name).toBeLessThan(luma(WALL));
      expect(sat(w), z.name).toBeLessThanOrEqual(0.6); // linear HSV; under M11 as first written Mossdeep was 0.75, Sunscar 0.86
    }
    // The floor is met with little to spare: the gain is the least that keeps every zone at 0.18 (to two places).
    const least = Math.min(...SECTORS.map((z) => luma(wallOf(stoneTint(z.wallColor, [0, 0, 0])))));
    expect(least).toBeLessThan(0.18 * (1 + 0.01 / 0.6));
  });

  test('each zone keeps its hue: its channels in the same order, and the zones\' hues exactly the colours\' own', () => {
    for (const z of SECTORS) {
      const t = stoneTint(z.wallColor, [0, 0, 0]), c = linOf(z.wallColor);
      expect(order(t), z.name).toEqual(order(c));
      expect(hue(t), z.name).toBeCloseTo(hue(c), 6);
    }
    const byHue = (f: (z: (typeof SECTORS)[number]) => number[]) => [...SECTORS].sort((a, b) => hue(f(a)) - hue(f(b))).map((z) => z.id);
    expect(byHue((z) => stoneTint(z.wallColor, [0, 0, 0]))).toEqual(byHue((z) => linOf(z.wallColor)));
  });

  test('it writes into the array given, and black gives the grey stone at the gain', () => {
    const out: Rgb = [0, 0, 0];
    expect(stoneTint(0x6a6866, out)).toBe(out);
    expect(stoneTint(0x000000, out)).toEqual([STONE_GAIN, STONE_GAIN, STONE_GAIN]);
  });
});

describe('the corridor\'s fog', () => {
  test('it is the Sky\'s by day and by night, and the shade\'s hue at the Sky\'s fog × 0.55 at a low sun', () => {
    const day = sky(60), low = sky(5);
    expect(corridorFog(day, [0, 0, 0])).toEqual(linOf(day.fogColor));
    expect(corridorFog(sky(5, 1, true), [0, 0, 0])).toEqual(linOf(low.fogColor));
    expect(corridorFog({ ...low, night: 1 }, [0, 0, 0])).toEqual(linOf(low.fogColor));
    const c = corridorFog(low, [0, 0, 0]); expect(c[2]).toBeGreaterThan(c[0]); expect(luma(c)).toBeCloseTo(0.55 * luma(linOf(low.fogColor)), 4);
    expect(DUSK_FOG_LUMA).toBe(0.55); expect(SHADE_HUE).toBe(0x3c3e58);
  });

  test('it turns smoothly: a 0.5° step of the sun moves the colour by less than a step', () => {
    let last = corridorFog(sky(40), [0, 0, 0]).slice();
    for (let a = 39.5; a >= 0; a -= 0.5) {
      const c = corridorFog(sky(a), [0, 0, 0]);
      for (let i = 0; i < 3; i++) expect(Math.abs(c[i] - last[i]), `${a}°`).toBeLessThan(0.01);
      last = c.slice();
    }
  });

  test('it writes into the array given', () => {
    const out: Rgb = [0, 0, 0];
    expect(corridorFog(sky(5), out)).toBe(out);
  });
});

describe('the place', () => {
  test('0 in the Yard, 1 from 12 m into the maze, 0 again beyond the outer wall', () => {
    expect(placeShare(0, 0)).toBe(0); expect(placeShare(70, 0)).toBe(0); expect(placeShare(76, 0)).toBeCloseTo(0.5); expect(placeShare(82, 30)).toBe(1);
    expect(placeShare(310, 0)).toBe(1); expect(placeShare(316, 0)).toBeCloseTo(0.5); expect(placeShare(322, 0)).toBe(0); expect(placeShare(NaN, 0)).toBe(0);
  });

  test('its edges come from the config, by the larger of |x| and |z|, in every direction', () => {
    expect((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL / 2).toBe(70);
    expect(CONFIG.GRID * CONFIG.CELL / 2).toBe(310);
    expect(PLACE_BLEND).toBe(12);
    expect(placeShare(0, -76)).toBeCloseTo(0.5); expect(placeShare(-76, 10)).toBeCloseTo(0.5); expect(placeShare(10, 76)).toBeCloseTo(0.5);
    expect(placeShare(-30, 316)).toBeCloseTo(0.5);
    expect(placeShare(Infinity, 0)).toBe(0); expect(placeShare(0, NaN)).toBe(0);
  });

  test('it is continuous: two positions 0.1 m apart differ by less than 0.01, and the ramp never dips', () => {
    let last = placeShare(60, 0);
    for (let x = 60.1; x <= 330; x += 0.1) {
      const p = placeShare(x, 0); expect(Math.abs(p - last), `${x} m`).toBeLessThan(0.01); last = p;
    }
  });
});

describe('nothing is allocated on a per-frame path', () => {
  const src = readFileSync('src/render/maze/pure/shade.ts', 'utf8');
  /** A function's body, from its `export function` line to the closing brace at the start of a line. */
  const body = (name: string): string => {
    const at = src.indexOf(`export function ${name}(`);
    expect(at, name).toBeGreaterThanOrEqual(0);
    return src.slice(at, src.indexOf('\n}', at) + 2);
  };

  test('the exported functions make no array, object, closure or helper that does', () => {
    for (const name of ['lowSun', 'shadeOf', 'mistShare', 'stoneTint', 'corridorFog', 'placeShare']) {
      const code = body(name).replace(/\/\/.*$/gm, '');
      expect(code, name).not.toMatch(/linearHex\(|\bnew\s|=>|\bfunction\s*\(|\.(?:slice|map|concat|from|assign)\(|\.\.\.|\bObject\./);
      // No array or object literal after the parameter list: a `[` that is not an index (`x[c]`), a `{` that is not a block.
      const inner = code.slice(code.indexOf('{', code.indexOf(')')));
      expect(inner, name).not.toMatch(/[=(,:?]\s*\[/);
      expect(inner, name).not.toMatch(/[=(,:?]\s*\{/);
    }
  });

  test('the anchors are frozen all the way down', () => {
    for (const a of [SHADE_DAY, SHADE_LOW, SHADE_NIGHT]) {
      expect(Object.isFrozen(a)).toBe(true);
      for (const c of [a.bounce, a.mistColor, a.sheetColor]) expect(Object.isFrozen(c)).toBe(true);
    }
  });
});
