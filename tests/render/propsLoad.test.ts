import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ATLAS_PX, CELL_PX, ROPE_CELL, UV_INSET_PX, decodeProps } from '../../src/render/propsFile';
import { KIT_SLICE_MS } from '../../src/render/kitLoad';
import { PropsAtlas, ROPE_COLOUR, loadProps } from '../../src/render/propsLoad';
import { codeOnly } from '../codeOnly';

// The hand tools load after the first frame: one raw fetch (the file is mostly JPEG, so it is not gzipped), the decode in
// slices, then one atlas and one material for every tool. A file that fails gives null and one warning, and the game plays on.

const file = readFileSync('src/render/baked/props.bin');
const committed = (): ArrayBuffer => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

let fetched: string[] = [];
let answer: () => Response | Promise<Response>;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  fetched = [];
  answer = () => new Response(committed());
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    return answer();
  });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A clock that reads `ms(i)` later at the end of step i than at its start (the loop reads it twice per step). */
function stepClock(ms: (i: number) => number): () => number {
  let reads = 0, t = 0;
  return () => (reads++ % 2 === 0 ? t : (t += ms(Math.floor(reads / 2) - 1)));
}

test('the page fetches the props file raw, once, and gets the tools the file holds', async () => {
  const props = await loadProps('/p.bin', async () => {});
  expect(fetched).toEqual(['/p.bin']);
  expect(props).not.toBeNull();
  expect([...props!.geometry.keys()]).toEqual(decodeProps(new Uint8Array(committed())).entries.map((e) => e.id));
  expect(props!.entries).toEqual(decodeProps(new Uint8Array(committed())).entries);
  expect(warn).not.toHaveBeenCalled();
});

test('a load that fails, or a file that is not SWPR, gives null and one warning, and throws nothing', async () => {
  const cases: [string, () => Response | Promise<Response>][] = [
    ['the fetch rejects', () => Promise.reject(new Error('offline'))],
    ['the host answers 404', () => new Response('nope', { status: 404 })],
    ['the body is not a props file', () => new Response(new TextEncoder().encode('<!doctype html><html>').buffer as ArrayBuffer)],
    ['the file is cut short', () => new Response(committed().slice(0, 300))],
    ['the file is empty', () => new Response(new ArrayBuffer(0))],
  ];
  for (const [name, a] of cases) {
    warn.mockClear();
    answer = a;
    expect(await loadProps('/p.bin', async () => {}), name).toBeNull();
    expect(warn, name).toHaveBeenCalledTimes(1);
  }
});

test('a yield that throws is a failed load, not a throw', async () => {
  const props = await loadProps('/p.bin', async () => { throw new Error('no frames'); }, stepClock(() => KIT_SLICE_MS));
  expect(props).toBeNull();
  expect(warn).toHaveBeenCalledTimes(1);
});

test('it yields whenever the steps since the last yield add up to KIT_SLICE_MS, and never after the last', async () => {
  // The file has an index step, one step per tool (n), then the finishing call: n + 1 yielding steps and the last.
  const n = decodeProps(new Uint8Array(committed())).entries.length;
  let yields = 0;
  await loadProps('/p.bin', async () => { yields++; }, stepClock(() => KIT_SLICE_MS));
  expect(yields).toBe(n + 1);

  yields = 0;
  await loadProps('/p.bin', async () => { yields++; }, stepClock(() => KIT_SLICE_MS / 2));
  // after every 2nd of the n + 1 yielding steps (the finishing call never yields): with n odd (49 objects since batch 2)
  // the last entry's step fills a slice and yields; with n even it is left half full
  expect(yields).toBe(Math.floor((n + 1) / 2));

  yields = 0;
  await loadProps('/p.bin', async () => { yields++; }, stepClock(() => 0.1));
  expect(yields).toBe(0);
});

test('main starts the props only after the first frame, from an animation-frame callback, never at the top of the module', () => {
  const main = codeOnly(readFileSync('src/main.ts', 'utf8'), true);
  const call = main.indexOf('startProps(');
  expect(call).toBeGreaterThan(0);
  expect(main.indexOf('startProps(', call + 1)).toBe(-1);
  // The page's first screen (the content notice, then the title: firstScreen) is put up at the module's top level.
  const toTitle = main.indexOf('} else firstScreen();');
  expect(toTitle).toBeGreaterThan(0);
  expect(call).toBeGreaterThan(toTitle); // after the title is on screen
  const raf = main.lastIndexOf('requestAnimationFrame(', call);
  expect(raf).toBeGreaterThan(toTitle);
  expect(main.slice(raf, call)).toMatch(/^requestAnimationFrame\(\(\) =>\s*onIdle\(\(\) => void $/); // the call is inside the frame's callback, at its first idle moment
});

// ---- the atlas

/**
 * A fake page: a canvas that records what is drawn on it, and an image decoder that answers per image or fails. `hold`
 * keeps every decode pending until `release()`; `noContext` makes getContext answer null; `drawThrows` makes drawImage throw.
 */
function fakePage(opts: { fail?: (n: number) => boolean; hold?: boolean; noContext?: boolean; drawThrows?: boolean } = {}) {
  const canvases: { width: number; height: number }[] = [];
  const draws: { canvas: number; args: unknown[] }[] = [];
  const fills: { canvas: number; style: string; args: number[] }[] = [];
  const bitmaps: { n: number; closed: number }[] = [];
  const pending: (() => void)[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const id = canvases.length;
      const ctx = {
        drawImage: (...args: unknown[]) => { if (opts.drawThrows) throw new Error('draw failed'); draws.push({ canvas: id, args }); },
        fillRect: (...args: number[]) => void fills.push({ canvas: id, style: ctx.fillStyle, args }),
        fillStyle: '',
      };
      const canvas = { width: 0, height: 0, getContext: () => (opts.noContext ? null : ctx) };
      canvases.push(canvas);
      return canvas;
    },
  });
  let decodes = 0;
  vi.stubGlobal('createImageBitmap', () => {
    const n = decodes++;
    return new Promise((resolve, reject) => {
      const settle = (): void => {
        if (opts.fail?.(n)) return reject(new Error('bad image'));
        const bmp = { n, closed: 0, close() { this.closed++; } };
        bitmaps.push(bmp);
        resolve(bmp);
      };
      if (opts.hold) pending.push(settle); else settle();
    });
  });
  return { canvases, draws, fills, bitmaps, decodes: () => decodes, release: () => pending.splice(0).forEach((f) => f()) };
}

const props = () => decodeProps(new Uint8Array(committed()));
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const values = (textures: 'low' | 'high') => ({ textures }) as never;

test('the atlas is 1024 on Low and 2048 above, rebuilt on a change, the old texture disposed, the material and its program the same', async () => {
  const page = fakePage();
  const atlas = new PropsAtlas(props(), 'high');
  await flush();
  expect(atlas.size).toBe(2048);
  expect(page.canvases[0]).toMatchObject({ width: 2048, height: 2048 });
  const material = atlas.material;
  const first = material.map!;
  const version = material.version;
  const dispose = vi.spyOn(first, 'dispose');

  atlas.graphics(values('high')); // the same size: nothing rebuilt
  expect(material.map).toBe(first);
  expect(dispose).not.toHaveBeenCalled();
  expect(page.canvases).toHaveLength(1);

  atlas.graphics(values('low'));
  expect(atlas.size).toBe(1024);
  expect(page.canvases[1]).toMatchObject({ width: 1024, height: 1024 });
  expect(atlas.material).toBe(material);
  expect(material.map).not.toBe(first);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(material.version).toBe(version); // no needsUpdate: three keeps the same program for a swapped map of the same type

  const second = material.map!;
  atlas.graphics(values('high'));
  expect(atlas.size).toBe(2048);
  expect(material.map).not.toBe(second);
  expect(material.map!.image).toBe(page.canvases[2]);
  expect(atlas.material).toBe(material);
});

test("the rope's cell [7, 7] is painted one flat rope colour at both sizes, over the blank, and no image is drawn there", async () => {
  const page = fakePage();
  const p = props();
  const atlas = new PropsAtlas(p, 'high');
  atlas.graphics(values('low'));
  await flush();
  for (const [canvas, px] of [[0, 2048], [1, 1024]] as const) {
    const s = px / 8;
    const fills = page.fills.filter((f) => f.canvas === canvas);
    expect(fills.map((f) => f.args), `${px}`).toEqual([[0, 0, px, px], [ROPE_CELL[0] * s, ROPE_CELL[1] * s, s, s]]);
    expect(fills[1].style).toBe(ROPE_COLOUR);
    expect(fills[1].style).not.toBe(fills[0].style);
  }
  expect(ROPE_COLOUR).toMatch(/^#[0-9a-f]{6}$/);
  // A warm hemp brown: red over green over blue, and mid-dark.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(ROPE_COLOUR.slice(i, i + 2), 16));
  expect(r).toBeGreaterThan(g);
  expect(g).toBeGreaterThan(b);
  expect((r + g + b) / 3).toBeGreaterThan(70);
  expect((r + g + b) / 3).toBeLessThan(170);
  // No object's block is the rope's: its image never lands there.
  for (const e of p.entries) expect([e.cell[0], e.cell[1]], e.id).not.toEqual([ROPE_CELL[0], ROPE_CELL[1]]);
});

test('given a renderer, the atlas uploads its texture at once, at once after a rebuild, and once more when the last decode of a build has landed, not per image', async () => {
  const page = fakePage({ hold: true });
  const p = props();
  const atlas = new PropsAtlas(p, 'high');
  const uploads: THREE.Texture[] = [];
  const upload = vi.fn((t: THREE.Texture) => void uploads.push(t));
  atlas.uploadWith({ initTexture: upload });
  expect(uploads).toEqual([atlas.material.map]); // at once: the blank, with the rope's cell
  const first = atlas.material.map!;
  const version = first.version;
  page.release();
  await flush();
  expect(page.draws).toHaveLength(p.entries.length);
  expect(uploads).toEqual([first, first]); // the build's images all in: one upload, not one an image
  expect(first.version).toBe(version + 1); // and marked once

  atlas.graphics(values('low')); // a rebuild: the new texture at once, then once its images are in
  const second = atlas.material.map!;
  expect(uploads).toEqual([first, first, second]);
  page.release();
  await flush();
  expect(uploads).toEqual([first, first, second, second]);

  // A decode that fails still counts as landed: the build is uploaded once the rest are in.
  const failing = fakePage({ fail: (n) => n === 0 });
  const b = new PropsAtlas(p, 'high');
  const bUploads: THREE.Texture[] = [];
  b.uploadWith({ initTexture: (t) => void bUploads.push(t) });
  await flush();
  expect(failing.draws).toHaveLength(p.entries.length - 1);
  expect(bUploads).toEqual([b.material.map, b.material.map]);

  // Disposed: nothing is uploaded again.
  atlas.dispose();
  atlas.uploadWith({ initTexture: upload });
  expect(upload).toHaveBeenCalledTimes(4);
});

test('each warning says what follows from it: an upload that fails is left to the first frame that draws a tool; a canvas missing or an image that will not decode stays plain wood (R37)', async () => {
  const said = (): string => String(warn.mock.calls.at(-1)?.[0]);
  // The renderer's upload throws: the texture is still marked, so three uploads it as a frame draws a tool.
  fakePage({ hold: true });
  const a = new PropsAtlas(props(), 'high');
  a.uploadWith({ initTexture: () => { throw new Error('context lost'); } });
  expect(warn).toHaveBeenCalledTimes(1);
  expect(said()).toMatch(/could not be uploaded/);
  expect(said()).toMatch(/first frame that draws a tool uploads it/);
  expect(said()).not.toMatch(/colours stay plain/);
  expect(a.material.map!.version).toBeGreaterThan(0); // marked for that draw's upload
  // No 2d canvas: one plain wood texture for every tool.
  warn.mockClear();
  fakePage({ noContext: true });
  new PropsAtlas(props(), 'high');
  expect(warn).toHaveBeenCalledTimes(1);
  expect(said()).toMatch(/no 2d canvas; everything in hand shows plain wood/);
  // An image that will not decode: its block stays plain wood, the rest are drawn.
  warn.mockClear();
  fakePage({ fail: (n) => n === 0 });
  new PropsAtlas(props(), 'high');
  await flush();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(said()).toMatch(/could not be decoded or drawn; its block stays plain wood/);
  // No image decoder at all: every block, not one, stays plain wood (R39).
  warn.mockClear();
  fakePage();
  vi.stubGlobal('createImageBitmap', undefined);
  new PropsAtlas(props(), 'high');
  expect(warn).toHaveBeenCalledTimes(1);
  expect(said()).toMatch(/every block stays plain wood/);
  expect(said()).not.toMatch(/its block/);
});

test('with no renderer given, the texture is marked once when its build\'s images are in, for the draw that shows it', async () => {
  const page = fakePage({ hold: true });
  const p = props();
  const atlas = new PropsAtlas(p, 'high');
  const tex = atlas.material.map!, version = tex.version;
  page.release();
  await flush();
  expect(page.draws).toHaveLength(p.entries.length);
  expect(tex.version).toBe(version + 1);
});

test('the atlas starts at the size it is asked for, and the texture follows glTF: flipY off, sRGB', () => {
  fakePage();
  const low = new PropsAtlas(props(), 'low');
  expect(low.size).toBe(1024);
  expect(low.material.map!.flipY).toBe(false);
  expect(low.material.map!.colorSpace).toBe('srgb');
  expect(low.material.roughness).toBe(0.85);
  expect(low.material.metalness).toBe(0);
});

test('each image matches its inset UV rectangle at either atlas resolution, including after a rebuild', async () => {
  const page = fakePage();
  const p = props();
  const atlas = new PropsAtlas(p, 'high');
  await flush();
  const rects = (canvas: number) => page.draws.filter((d) => d.canvas === canvas).map((d) => d.args.slice(1));
  const expected = (px: number) => p.entries.map(({ cell: [col, row, span] }) => {
    const side = span * CELL_PX - 2 * UV_INSET_PX;
    return [col * CELL_PX + UV_INSET_PX, row * CELL_PX + UV_INSET_PX, side, side].map(v => v * px / ATLAS_PX);
  });
  expect(rects(0)).toHaveLength(p.entries.length);
  expect(rects(0).sort()).toEqual(expected(2048).sort());
  expect(page.decodes()).toBe(p.entries.length);

  atlas.graphics(values('low'));
  await flush();
  expect(rects(1).sort()).toEqual(expected(1024).sort());
  expect(page.decodes()).toBe(2 * p.entries.length); // each size decodes the images from their bytes again
});

test('the material is there at once, and an image that decodes after a size change lands on the current atlas', async () => {
  const page = fakePage();
  const atlas = new PropsAtlas(props(), 'high');
  expect(atlas.material.map).toBeTruthy(); // before any image has decoded
  atlas.graphics(values('low')); // changed before the decodes land
  await flush();
  expect(page.draws.filter((d) => d.canvas === 1)).toHaveLength(props().entries.length);
  expect(page.draws.filter((d) => d.canvas === 0)).toHaveLength(0); // the first build's decodes were stale: closed, not drawn
});

test('an image that will not decode warns once, leaves its block blank, and the rest is drawn', async () => {
  const page = fakePage({ fail: (n) => n === 0 });
  const atlas = new PropsAtlas(props(), 'high');
  await flush();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(page.draws).toHaveLength(props().entries.length - 1);
  atlas.graphics(values('low'));
  await flush();
  expect(warn).toHaveBeenCalledTimes(1); // the rebuild's decodes succeed, and a second failure would not warn again
});

test('a draw that throws, or a canvas with no 2d context, warns once and throws nothing', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    fakePage({ drawThrows: true });
    const a = new PropsAtlas(props(), 'high');
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(a.material.map).toBeTruthy();

    warn.mockClear();
    const page = fakePage({ noContext: true });
    const b = new PropsAtlas(props(), 'high');
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(b.material.map!.image).toMatchObject({ width: 1, height: 1 }); // the 1 x 1 stand-in
    expect(b.size).toBe(2048);
    expect(page.decodes()).toBe(0);
    b.graphics(values('low'));
    expect(warn).toHaveBeenCalledTimes(1);
    await flush();
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', unhandled);
  }
});

test('every bitmap handed out is closed once drawn: after the first build, after a size change, and for a decode that lands late', async () => {
  const page = fakePage();
  const p = props();
  const atlas = new PropsAtlas(p, 'high');
  await flush();
  expect(page.bitmaps).toHaveLength(p.entries.length);
  expect(page.bitmaps.every((b) => b.closed === 1)).toBe(true);

  atlas.graphics(values('low'));
  await flush();
  expect(page.bitmaps).toHaveLength(2 * p.entries.length);
  expect(page.bitmaps.every((b) => b.closed === 1)).toBe(true);

  // A size change while the decodes are pending: the old build's bitmaps are closed unpainted, the new one's drawn then closed.
  const held = fakePage({ hold: true });
  const b = new PropsAtlas(p, 'high');
  b.graphics(values('low'));
  held.release();
  await flush();
  expect(held.bitmaps).toHaveLength(2 * p.entries.length);
  expect(held.bitmaps.every((x) => x.closed === 1)).toBe(true);
  expect(held.draws.every((d) => d.canvas === 1)).toBe(true);
  expect(held.draws).toHaveLength(p.entries.length);
});

test('dispose() frees the texture, the material and the canvas, closes a decode that lands after it, and makes graphics() a no-op', async () => {
  const page = fakePage({ hold: true });
  const atlas = new PropsAtlas(props(), 'high');
  const tex = atlas.material.map!;
  const texDispose = vi.spyOn(tex, 'dispose');
  const matDispose = vi.spyOn(atlas.material, 'dispose');
  atlas.dispose();
  expect(texDispose).toHaveBeenCalledTimes(1);
  expect(matDispose).toHaveBeenCalledTimes(1);
  expect(page.canvases[0].width).toBe(0);
  page.release(); // the decodes land after dispose
  await flush();
  expect(page.bitmaps.length).toBeGreaterThan(0);
  expect(page.bitmaps.every((b) => b.closed === 1)).toBe(true);
  expect(page.draws).toHaveLength(0);
  atlas.graphics(values('low'));
  expect(atlas.size).toBe(2048);
  expect(page.canvases).toHaveLength(1);
  atlas.dispose(); // twice is harmless
  expect(texDispose).toHaveBeenCalledTimes(1);
});

test('with no document the atlas is a 1 x 1 texture, and still follows the size', () => {
  expect(typeof document).toBe('undefined');
  const atlas = new PropsAtlas(props(), 'high');
  const first = atlas.material.map!;
  expect(first.image).toMatchObject({ width: 1, height: 1 });
  expect(atlas.size).toBe(2048);
  atlas.graphics(values('low'));
  expect(atlas.size).toBe(1024);
  expect(atlas.material.map).not.toBe(first);
  expect(atlas.material.map!.image).toMatchObject({ width: 1, height: 1 });
});

// ---- who hears

test('importing the module fetches nothing; listeners are called once on load, and at once when added after it', async () => {
  vi.resetModules();
  const m = await import('../../src/render/propsLoad');
  expect(fetched).toEqual([]);
  const early = vi.fn();
  m.onProps(early);
  expect(early).not.toHaveBeenCalled();
  await m.startProps('/p.bin', () => 'high', async () => {});
  expect(early).toHaveBeenCalledTimes(1);
  const [p, atlas] = early.mock.calls[0];
  expect([...p.geometry.keys()]).toEqual(decodeProps(new Uint8Array(committed())).entries.map((e) => e.id));
  expect(atlas).toBeInstanceOf(m.PropsAtlas);
  const late = vi.fn();
  m.onProps(late);
  expect(late).toHaveBeenCalledTimes(1);
  expect(late.mock.calls[0][1]).toBe(atlas);
  await m.startProps('/p.bin', () => 'high', async () => {}); // a second start is the same load
  expect(fetched).toEqual(['/p.bin']);
  expect(early).toHaveBeenCalledTimes(1);
});

test('a listener taken off before the load is not called (a run freed while the file comes); taking it off after does nothing', async () => {
  vi.resetModules();
  const m = await import('../../src/render/propsLoad');
  const gone = vi.fn(), kept = vi.fn();
  const drop = m.onProps(gone);
  m.onProps(kept);
  drop();
  drop(); // twice is harmless
  await m.startProps('/p.bin', () => 'high', async () => {});
  expect(gone).not.toHaveBeenCalled();
  expect(kept).toHaveBeenCalledTimes(1);
  const late = vi.fn();
  const dropLate = m.onProps(late);
  expect(late).toHaveBeenCalledTimes(1);
  expect(() => dropLate()).not.toThrow();
});

test('a listener that throws does not stop the others or the game', async () => {
  vi.resetModules();
  const m = await import('../../src/render/propsLoad');
  const bad = vi.fn(() => { throw new Error('boom'); });
  const good = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.onProps(bad);
  m.onProps(good);
  await m.startProps('/p.bin', () => 'low', async () => {});
  expect(good).toHaveBeenCalledTimes(1);
  expect(() => m.onProps(bad)).not.toThrow();
});

test('an atlas that cannot be built, or a settings read that throws, warns once, calls nobody and rejects nothing', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    vi.resetModules();
    const m = await import('../../src/render/propsLoad');
    const cb = vi.fn();
    m.onProps(cb);
    await m.startProps('/p.bin', () => { throw new Error('no settings'); }, async () => {});
    expect(cb).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);

    warn.mockClear();
    vi.resetModules();
    const m2 = await import('../../src/render/propsLoad');
    vi.stubGlobal('document', { createElement: () => { throw new Error('no canvas'); } }); // the atlas's constructor throws
    const cb2 = vi.fn();
    m2.onProps(cb2);
    await m2.startProps('/p.bin', () => 'high', async () => {});
    expect(cb2).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    await flush();
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', unhandled);
  }
});

test('a failed start warns once, calls nobody, and the listeners stay waiting', async () => {
  vi.resetModules();
  const m = await import('../../src/render/propsLoad');
  answer = () => new Response('x', { status: 500 });
  const cb = vi.fn();
  m.onProps(cb);
  await m.startProps('/p.bin', () => 'high', async () => {});
  expect(cb).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledTimes(1);
});
