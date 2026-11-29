import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { PAINT_FLAT, PAINT_NAMES, PAINT_SIZE, type PaintName } from '../../src/render/gfx/painters';
import { sessionBank, startSessionBank } from '../../src/render/gfx/textureBank';
import { makeTextures } from '../../src/render/textures';
import { PINNED, fnv } from './texturePins';

test('every painted texture keeps its bytes, to the last one', () => {
  const tex = makeTextures();
  const sizes = Object.fromEntries(Object.entries(tex).map(([name, t]) => [name, `${t.image.width}x${t.image.height}`]));
  expect(sizes).toEqual({ grass: '256x256', groove: '128x128', burrow: '256x256', vine: '256x512', paper: '256x256' });
  const hashes = Object.fromEntries(Object.entries(tex).map(([name, t]) => [name, fnv((t.image as { data: Uint8Array }).data)]));
  const { stone: _stone, floor: _floor, ...worn } = PINNED; // the legacy stone and floor are painted no more (their painters keep their pins)
  expect(hashes).toEqual(worn);
});

test('textures fall back to procedural DataTextures without a DOM', () => {
  expect(typeof document).toBe('undefined');
  const tex = makeTextures();
  expect(Object.keys(tex).sort()).toEqual(['burrow', 'grass', 'groove', 'paper', 'vine']);
  for (const t of Object.values(tex)) {
    expect(t).toBeInstanceOf(THREE.DataTexture);
    expect(t.colorSpace).toBe(THREE.SRGBColorSpace);
    const { data } = t.image as { data: Uint8Array };
    // Procedural, not a flat fill.
    expect(new Set(Array.from(data.subarray(0, 4096), (v, i) => (i % 4 === 0 ? v : -1))).size).toBeGreaterThan(4);
  }
  // Vines are cut out: some pixels transparent, some opaque.
  const vine = (tex.vine.image as { data: Uint8Array }).data;
  const alphas = vine.filter((_, i) => i % 4 === 3);
  expect(alphas.some((a) => a === 0)).toBe(true);
  expect(alphas.some((a) => a === 255)).toBe(true);
  // The burrow mark is a ragged patch on a clear ground: transparent at the corners, solid in the middle (M10).
  const burrow = tex.burrow.image as { data: Uint8Array; width: number; height: number };
  const alphaAt = (x: number, y: number) => burrow.data[(y * burrow.width + x) * 4 + 3];
  expect(alphaAt(0, 0)).toBe(0);
  expect(alphaAt(burrow.width - 1, burrow.height - 1)).toBe(0);
  expect(alphaAt(burrow.width / 2, burrow.height / 2)).toBe(255);
});

test('with no bank (Node, the dev line-up) makeTextures paints at once, the pinned bytes', () => {
  expect(sessionBank()).toBeNull();
  const tex = makeTextures();
  for (const name of PAINT_NAMES) expect(fnv((tex[name].image as { data: Uint8Array }).data), name).toBe(PINNED[name]);
});

test('the legacy stone and floor are painted no more: nothing has worn them since look C (s3 ledger 204, Task 14 review M-6)', () => {
  // Neither built nor asked of the bank: makeTextures leaves them out, and the page's warm list (PAINT_NAMES, which main.ts
  // and the look pages prepare) names only what makeTextures builds. Their painters stay, pinned (painters.test.ts).
  const tex = makeTextures() as unknown as Record<string, unknown>;
  expect(tex.stone).toBeUndefined(); expect(tex.floor).toBeUndefined();
  expect(PAINT_NAMES).toEqual(['grass', 'groove', 'burrow', 'vine', 'paper']);
  expect(PAINT_NAMES).toEqual(Object.keys(makeTextures()));
  expect(readFileSync('src/render/textures.ts', 'utf8')).not.toMatch(/bankTexture\(\s*['"](?:stone|floor)['"]/);
});

test('no module reads a stone or floor texture off the textures: none wears one, so none is missed (s3 ledger 204)', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(?:ts|mjs|js)$/.test(e.name) ? [`${dir}/${e.name}`] : []));
  const holders: string[] = [];
  for (const f of [...files('src'), ...files('scripts')]) {
    const src = readFileSync(f, 'utf8');
    // Every name a module holds the textures by: what makeTextures() is put in, and what is typed Textures.
    const names = new Set([...src.matchAll(/\b(\w+)\s*=\s*makeTextures\(\)/g), ...src.matchAll(/\b(\w+)\s*:\s*Textures\b/g)].map((m) => m[1]));
    if (names.size > 0) holders.push(f);
    for (const n of names) {
      expect(src, `${f}: ${n}`).not.toMatch(new RegExp(`\\b${n}\\s*\\??\\.\\s*(?:stone|floor)\\b|\\b${n}\\s*\\[\\s*['"](?:stone|floor)['"]|\\{[^}]*\\b(?:stone|floor)\\b[^}]*\\}\\s*=\\s*${n}\\b`));
    }
    // Nor asks a painter or the bank for either by name, but the painters' own module.
    if (f !== 'src/render/gfx/painters.ts') expect(src, f).not.toMatch(/(?:bankTexture|paintAll|paintJob|prepare|ready|whenReady)\(\s*\[?\s*['"](?:stone|floor)['"]/);
  }
  // The scan saw every module that holds them: the game, the maze, the props' builders, the base and the dev pages.
  expect(holders).toEqual(expect.arrayContaining([
    'src/game/Game.ts', 'src/render/maze.ts', 'src/render/props.ts', 'src/render/base.ts',
    'src/dev/baselook.ts', 'src/dev/lineup.ts', 'src/dev/mazeExhibits/figures.ts',
  ]));
});

// Last in this file: it starts the session's bank, which the module keeps.
test('with a bank not ready yet, a texture starts as its flat colour and takes its pixels when they come', async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn));
  try {
    let t = 0;
    const bank = startSessionBank({ worker: null, now: () => (t += 1), rest: () => Promise.resolve() });
    const tex = makeTextures();
    const versions = new Map<PaintName, number>();
    for (const name of PAINT_NAMES) {
      const { data, width, height } = tex[name].image as { data: Uint8Array; width: number; height: number };
      expect([width, height], name).toEqual([PAINT_SIZE[name].w, PAINT_SIZE[name].h]);
      const flat = PAINT_FLAT[name];
      expect(data.every((b, i) => b === flat[i % 4]), name).toBe(true);
      expect(tex[name]).toBeInstanceOf(THREE.DataTexture);
      expect(tex[name].colorSpace).toBe(THREE.SRGBColorSpace);
      versions.set(name, tex[name].version);
    }
    expect(tex.grass.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.vine.wrapS).toBe(THREE.ClampToEdgeWrapping);
    await bank.prepare(PAINT_NAMES);
    const painted = () => PAINT_NAMES.filter((name) => fnv((tex[name].image as { data: Uint8Array }).data) === PINNED[name]);
    const bumped = () => PAINT_NAMES.filter((name) => tex[name].version > versions.get(name)!);
    expect(painted()).toEqual([]); // the bytes are in, but no texture takes them before a frame
    /** A draw, as the renderer does it: each texture marked for upload is uploaded, and three calls its onUpdate. */
    const draw = (): number => {
      let uploads = 0;
      for (const name of PAINT_NAMES) {
        const t = tex[name];
        if (t.onUpdate) {
          t.onUpdate(t);
          uploads++;
        }
      }
      return uploads;
    };
    const perDraw: number[] = [];
    for (const count of [2, 4, 5]) {
      frames.shift()!(0);
      expect(painted().length).toBe(count);
      expect(bumped()).toEqual(painted());
      perDraw.push(draw());
    }
    expect(perDraw).toEqual([2, 2, 1]);
    expect(PAINT_NAMES.filter((name) => tex[name].onUpdate !== null)).toEqual([]); // each heard its upload, once
    frames.shift()!(0); // the last pair is up: no frame asked for after it
    expect(frames).toEqual([]);
    // A run started now gets the bytes at once.
    const next = makeTextures();
    for (const name of PAINT_NAMES) expect(fnv((next[name].image as { data: Uint8Array }).data), name).toBe(PINNED[name]);
    expect(frames).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});
