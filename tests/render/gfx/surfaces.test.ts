import * as THREE from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CardSet, TexelSet } from '../../../src/render/gfx/paint/pbr';
import { PAINT_NAMES, paintAll, type PaintKey } from '../../../src/render/gfx/painters';
import { SET_ANISOTROPY, Surfaces, sessionSurfaces, uploadCost, type SurfaceSet } from '../../../src/render/gfx/surfaces';
import { PainterError, TextureBank, type PaintWorker } from '../../../src/render/gfx/textureBank';

// A few sets beside the checker, for this file only: a big one (its maps cost the pacer 1 each), one whose painter
// throws, a card, a set of two maps, and a fixed data set. The real families' sets are kept.
vi.mock('../../../src/render/gfx/paint/fxCards', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/render/gfx/paint/fxCards')>();
  const testbig: TexelSet = {
    kind: 'texels', maps: 3, size: 512, metres: 2, strength: 2, rough: 0.6, flat: [100, 110, 120],
    paint: (u, _v, o) => { o.h = u < 0.5 ? 0 : 1; o.r = o.g = o.b = 0.4; },
  };
  const testboom: TexelSet = {
    kind: 'texels', maps: 3, size: 64, metres: 1, strength: 2, rough: 0.5, flat: [90, 90, 90],
    paint: () => { throw new Error('this painter has a bug'); },
  };
  const testcard: CardSet = {
    kind: 'card', size: 64, count: 4, seed: 1, flat: [30, 90, 20],
    stamp: (i, _rand, put) => put(i * 3, i * 3, 30, 90, 20),
  };
  const testpair: TexelSet = {
    kind: 'texels', maps: 2, size: 64, metres: 3, strength: 2, rough: 0.7, flat: [60, 50, 40],
    paint: (u, v, o) => { o.h = u * v; o.r = 0.3; o.g = 0.25; o.b = 0.2; },
  };
  const testdata: TexelSet = {
    kind: 'texels', maps: 1, size: 32, metres: 1, strength: 0, rough: 1, fixed: true, data: true, flat: [128, 128, 128],
    paint: (u, _v, o) => { o.r = o.g = o.b = u; },
  };
  return { ...real, FX_CARDS: { ...real.FX_CARDS, testbig, testboom, testcard, testpair, testdata } };
});

/** A worker that paints at once, as paintWorker.ts does: a painter that throws is its own error answer. */
function instantWorker() {
  const n = { starts: 0, paints: [] as PaintKey[], closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return {
      paint: async (key) => {
        n.paints.push(key);
        try {
          return paintAll(key);
        } catch (e) {
          throw new PainterError(String(e));
        }
      },
      close: () => void n.closes++,
    };
  };
  return { worker, n };
}

let bank: TextureBank;
let n: ReturnType<typeof instantWorker>['n'];
let frames: (() => void)[];

beforeEach(() => {
  const w = instantWorker();
  n = w.n;
  frames = [];
  let t = 0;
  bank = new TextureBank({
    cache: Promise.resolve(null), worker: w.worker, now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => frames.push(fn),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Lets every promise of the moment run. */
const flush = (): Promise<void> => new Promise((done) => setImmediate(done));

/** The bank gets the key ready (asking for it if no one has), and what waits for it hears. */
async function paint(key: PaintKey): Promise<void> {
  await bank.prepare([key]);
  await flush();
}

/** `count` animation frames, each a draw of the sets `shown` (three calls onUpdate on what it uploads). */
async function drawFrames(count: number, ...shown: SurfaceSet[]): Promise<void> {
  for (let i = 0; i < count; i++) {
    for (const fn of frames.splice(0)) fn();
    for (const s of shown) for (const t of [s.map, s.normalMap, s.roughnessMap]) t?.onUpdate?.(t);
    await flush();
  }
}

const bytesOf = (t: THREE.DataTexture): number[] => [...(t.image as { data: Uint8Array }).data];

/** initTexture as three's renderer does it: the texture is uploaded now, and its onUpdate is called as it is. */
const threeInit = () => vi.fn((t: THREE.Texture) => t.onUpdate?.(t));

test('with no bank a set is its stand-ins: real 1 x 1 textures in the flat colour', () => {
  const s = new Surfaces('high', null).set('check');
  expect(s.map.image.width).toBe(1);
  expect(s.normalMap!.image.data!.slice(0, 3)).toEqual(new Uint8Array([128, 128, 255]));
  expect(s.map.colorSpace).toBe(THREE.SRGBColorSpace);
  expect(s.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
  expect(s.map.wrapS).toBe(THREE.RepeatWrapping);
  // The rest of S4: opaque in its flat colour, roughness as grey, every texture set up as the painted one will be.
  expect(bytesOf(s.map)).toEqual([143, 138, 130, 255]);
  expect(bytesOf(s.roughnessMap!)).toEqual([204, 204, 204, 255]);
  expect(s.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);
  for (const t of [s.map, s.normalMap!, s.roughnessMap!]) {
    expect(t).toBeInstanceOf(THREE.DataTexture);
    expect([t.wrapS, t.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
    expect(t.generateMipmaps).toBe(true);
    expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(t.magFilter).toBe(THREE.LinearFilter);
    expect(t.anisotropy).toBe(SET_ANISOTROPY);
    expect(t.version).toBeGreaterThan(0); // marked for its first upload
  }
  expect(SET_ANISOTROPY).toBe(4);
  expect([s.metres, s.rough]).toEqual([1, 0.8]);
});

test("S5: with no bank nothing is painted or asked for; a quality change keeps the stand-ins; settled() is at once", async () => {
  const surfaces = new Surfaces('high', null), s = surfaces.set('check');
  surfaces.setQuality('low');
  expect(s.map.image.width).toBe(1);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(surfaces.set('check')).toBe(s);
});

test('a card is one map, clear until painted, a metre a copy; two maps have no roughness map; a data set holds numbers; metres set the repeat', () => {
  const surfaces = new Surfaces('high', null);
  const card = surfaces.set('testcard');
  expect([card.normalMap, card.roughnessMap, card.metres, card.rough]).toEqual([null, null, 1, 1]);
  expect(bytesOf(card.map)).toEqual([30, 90, 20, 0]); // P16: clear
  expect(card.map.colorSpace).toBe(THREE.SRGBColorSpace);
  const pair = surfaces.set('testpair');
  expect(pair.normalMap).not.toBeNull();
  expect(pair.roughnessMap).toBeNull();
  expect(pair.rough).toBe(0.7);
  for (const t of [pair.map, pair.normalMap!]) expect([t.repeat.x, t.repeat.y]).toEqual([1 / 3, 1 / 3]);
  const data = surfaces.set('testdata');
  expect(data.map.colorSpace).toBe(THREE.NoColorSpace);
  expect(data.normalMap).toBeNull();
  expect(surfaces.set('testbig').map.repeat.x).toBe(0.5);
  expect(() => surfaces.set('nosuch')).toThrow(/nosuch/);
});

test("the painted bytes land in the same texture objects, as views of the bank's buffer, through the pacer", async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), map = s.map, v0 = map.version;
  await paint('check@64'); await drawFrames(4);
  expect(surfaces.set('check').map).toBe(map);
  expect(map.image.width).toBe(64); expect(map.version).toBeGreaterThan(v0);
  expect(map.image.data!.buffer).toBe(bank.ready('check@64')!.buffer);
  expect(s.normalMap!.image.data!.byteOffset).toBe(64 * 64 * 4);
  // Each map's own part of the bytes, at its size, and set up as its stand-in was.
  const bytes = bank.ready('check@64')!, part = 64 * 64 * 4;
  expect(bytesOf(s.roughnessMap!)).toEqual([...bytes.subarray(2 * part)]);
  for (const t of [s.map, s.normalMap!, s.roughnessMap!]) {
    expect([t.image.width, t.image.height]).toEqual([64, 64]);
    expect(t.wrapS).toBe(THREE.RepeatWrapping);
    expect(t.anisotropy).toBe(SET_ANISOTROPY);
  }
  expect(map.colorSpace).toBe(THREE.SRGBColorSpace);
});

test("a texture taking new bytes frees its GPU copy (a new size needs a new one) and, with the renderer, is uploaded as it takes them; that is not a run's end", async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), init = threeInit();
  surfaces.useRenderer({ initTexture: init });
  const disposed = vi.fn();
  s.map.addEventListener('dispose', disposed);
  await paint('check@64'); await drawFrames(4); // nothing draws it
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(init.mock.calls.map(([t]) => t)).toEqual([s.map, s.normalMap, s.roughnessMap]); // each once, as it took its bytes
  expect(s.map.onUpdate).toBeNull(); // heard its upload
  surfaces.setQuality('low'); // painted to painted: the same
  await paint('check@32'); await drawFrames(4);
  expect(disposed).toHaveBeenCalledTimes(2);
  expect(s.map.image.width).toBe(32);
  expect(init).toHaveBeenCalledTimes(6); // and no run's-end upload besides
  // With no renderer, the draw that shows it uploads it, as every texture.
  const lazy = new Surfaces('high', bank), l = lazy.set('testpair');
  await paint('testpair@64'); await drawFrames(1);
  expect(l.map.image.width).toBe(64);
  expect(l.map.onUpdate).not.toBeNull(); // waiting for that draw
});

test('with the renderer, a frame uploads exactly the cost it is given, whether the sets are on screen or not (they land in the maze, or Texture quality changes away from the yard)', async () => {
  const surfaces = new Surfaces('high', bank), big = surfaces.set('testbig'), check = surfaces.set('check'), init = threeInit();
  surfaces.useRenderer({ initTexture: init });
  await paint('testbig@512'); await paint('check@64');
  const uploadsPerFrame = async (count: number): Promise<number[]> => {
    const out: number[] = [];
    for (let f = 0; f < count; f++) {
      const from = init.mock.calls.length;
      await drawFrames(1); // nothing shown
      out.push(init.mock.calls.length - from);
    }
    return out;
  };
  expect(await uploadsPerFrame(4)).toEqual([2, 4, 0, 0]); // the big set's maps cost 1 each, the checker's 0.25
  expect(init.mock.calls.map(([t]) => t)).toEqual([big.map, big.normalMap, big.roughnessMap, check.map, check.normalMap, check.roughnessMap]);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  init.mockClear();
  surfaces.setQuality('low');
  await paint('testbig@256'); await paint('check@32');
  expect(await uploadsPerFrame(3)).toEqual([6, 0, 0]); // six maps of 0.25
  expect(big.map.image.width).toBe(256);
});

test('High, Low, High in separate ticks while the first landing waits in the pacer: only the last landing is taken, each texture once', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), init = threeInit();
  surfaces.useRenderer({ initTexture: init });
  const disposed = vi.fn();
  s.map.addEventListener('dispose', disposed);
  await paint('check@64'); // landed: its uploads wait in the pacer
  surfaces.setQuality('low');
  await Promise.resolve(); // a tick: check@32 goes to the bank
  surfaces.setQuality('high'); // the bytes are in hand: it lands again at once
  await drawFrames(4);
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(init.mock.calls.map(([t]) => t)).toEqual([s.map, s.normalMap, s.roughnessMap]);
  expect(s.map.image.width).toBe(64);
  expect(s.map.image.data!.buffer).toBe(bank.ready('check@64')!.buffer);
  await expect(surfaces.settled()).resolves.toBeUndefined();
});

test("a change back to the size it shows cancels the other size's whenReady: a paint already in the worker is dropped as it lands", async () => {
  const asked: { key: PaintKey; done: (d: Uint8Array<ArrayBuffer>) => void }[] = [];
  const worker = (): PaintWorker => ({ paint: (key) => new Promise((done) => asked.push({ key, done })), close() {} });
  let t = 0;
  const held = new TextureBank({
    cache: Promise.resolve(null), worker, now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => frames.push(fn),
  });
  const inWorker = async (key: PaintKey): Promise<void> => {
    while (!asked.some((a) => a.key === key)) await flush();
  };
  const answer = async (key: PaintKey): Promise<void> => {
    await inWorker(key);
    asked.find((a) => a.key === key)!.done(paintAll(key));
    await flush();
  };
  const surfaces = new Surfaces('low', held), s = surfaces.set('check');
  await answer('check@32'); await drawFrames(2, s);
  expect(s.map.image.width).toBe(32);
  surfaces.setQuality('high');
  await Promise.resolve(); // a tick: check@64 goes to the bank
  await inWorker('check@64'); // and is being painted
  surfaces.setQuality('low'); // back to what it shows
  await answer('check@64'); // the paint finishes
  expect(held.ready('check@64')).toBeNull();
  await drawFrames(4, s);
  for (const tex of [s.map, s.normalMap!, s.roughnessMap!]) expect(tex.image.width).toBe(32);
  await expect(surfaces.settled()).resolves.toBeUndefined();
});

test("what a material's builder sets on a texture (Task 5's path edge: wrapT clamped, its second UV set) holds when the bytes land, at a new size, and on a run's end's upload", async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), map = s.map, init = vi.fn();
  surfaces.useRenderer({ initTexture: init });
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.channel = 1;
  const asBuilt = (): unknown[] => [s.map, map.wrapS, map.wrapT, map.channel, map.repeat.x, map.colorSpace, map.anisotropy];
  const built = asBuilt();
  expect(built).toEqual([map, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, 1, 1, THREE.SRGBColorSpace, SET_ANISOTROPY]);
  await paint('check@64'); await drawFrames(4, s);
  expect(map.image.width).toBe(64);
  expect(asBuilt()).toEqual(built);
  surfaces.setQuality('low');
  await paint('check@32'); await drawFrames(4, s);
  expect(map.image.width).toBe(32);
  expect(asBuilt()).toEqual(built);
  map.dispose(); // a run's end
  await drawFrames(2);
  expect(init).toHaveBeenCalledWith(map);
  expect(asBuilt()).toEqual(built);
  expect(s.normalMap!.wrapT).toBe(THREE.RepeatWrapping); // the others as they were
});

test('each map costs the pacer max(0.25, w·h / 512²): a set of 512 px takes two draws at High and one at Low', async () => {
  expect([uploadCost(64, 64), uploadCost(256, 256), uploadCost(512, 512), uploadCost(1024, 512)]).toEqual([0.25, 0.25, 1, 2]);
  const add = vi.spyOn(bank.uploads, 'add');
  const surfaces = new Surfaces('high', bank), big = surfaces.set('testbig');
  await paint('testbig@512');
  expect(add.mock.calls.map(([, cost]) => cost)).toEqual([1, 1, 1]);
  await drawFrames(1, big);
  expect([big.map.image.width, big.normalMap!.image.width, big.roughnessMap!.image.width]).toEqual([512, 512, 1]);
  await drawFrames(1, big);
  expect(big.roughnessMap!.image.width).toBe(512);
  add.mockClear();
  surfaces.setQuality('low');
  await paint('testbig@256');
  expect(add.mock.calls.map(([, cost]) => cost)).toEqual([0.25, 0.25, 0.25]);
  await drawFrames(1, big);
  expect([big.map.image.width, big.normalMap!.image.width, big.roughnessMap!.image.width]).toEqual([256, 256, 256]);
});

test('quality changed twice while painting: the last wins, the older paint is dropped (Review Focus 1)', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  const textures = [s.map, s.normalMap, s.roughnessMap];
  surfaces.setQuality('low'); surfaces.setQuality('high'); surfaces.setQuality('low');
  await paint('check@64'); await paint('check@32'); await drawFrames(6);
  expect(s.map.image.width).toBe(32);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  // No program can change: the same set, the same three textures, each now holding the last choice's bytes.
  expect(surfaces.set('check')).toBe(s);
  expect([s.map, s.normalMap, s.roughnessMap]).toEqual(textures);
  for (const t of textures) expect(t!.image.data!.buffer).toBe(bank.ready('check@32')!.buffer);
  expect(bank.ready('check@64')).toBeNull(); // P18: the other size let go once this one is in
});

test('a quality change while the older size waits in the pacer: those uploads are dropped, and a change back keeps what it shows', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  await paint('check@64');
  surfaces.setQuality('low'); // its uploads are queued, not yet taken
  await paint('check@32'); await drawFrames(6);
  expect(s.map.image.width).toBe(32);
  expect(s.normalMap!.image.width).toBe(32);
  // Back to High, and to Low again within the tick: the textures hold Low's bytes throughout and ask nothing new.
  surfaces.setQuality('high');
  surfaces.setQuality('low');
  await flush(); await drawFrames(6);
  for (const t of [s.map, s.normalMap!, s.roughnessMap!]) expect(t.image.width).toBe(32);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(n.paints).toEqual(['check@64', 'check@32']);
  // Back to High until its bytes are in and its uploads queued, then to Low: those uploads are dropped, and High's
  // bytes let go, though Low's never had to be taken again.
  surfaces.setQuality('high');
  await paint('check@64');
  expect(bank.ready('check@64')).not.toBeNull();
  surfaces.setQuality('low');
  await drawFrames(6, s);
  for (const t of [s.map, s.normalMap!, s.roughnessMap!]) expect(t.image.width).toBe(32);
  expect(bank.ready('check@64')).toBeNull();
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(n.paints).toEqual(['check@64', 'check@32', 'check@64']);
});

test('freed at a run\'s end, a set still holds its bytes for the next upload (Review Focus 5)', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  await paint('check@64'); await drawFrames(4); s.map.dispose();
  expect(s.map.image.data!.length).toBe(64 * 64 * 4);
});

test('sets asked for in one tick go to the bank in one prepare, at the quality in force when it goes (P6)', async () => {
  const prepare = vi.spyOn(bank, 'prepare');
  const surfaces = new Surfaces('high', bank);
  surfaces.set('check'); surfaces.set('testpair'); surfaces.set('testcard'); surfaces.set('check');
  surfaces.setQuality('low'); surfaces.setQuality('high'); surfaces.setQuality('low');
  expect(prepare).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(prepare.mock.calls).toEqual([[['check@32', 'testpair@32', 'testcard@32']]]);
  await flush(); await drawFrames(2);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(n).toEqual({ starts: 1, paints: ['check@32', 'testpair@32', 'testcard@32'], closes: 1 });
  // The card's one map and the pair's two take their parts.
  const card = surfaces.set('testcard'), pair = surfaces.set('testpair');
  expect(card.map.image.width).toBe(32);
  expect(bytesOf(card.map).slice(0, 4)).toEqual([30, 90, 20, 255]);
  expect(pair.normalMap!.image.data!.byteOffset).toBe(32 * 32 * 4);
  expect(prepare).toHaveBeenCalledTimes(1);
});

test('settled() waits until every set asked for is painted and in its textures, which the pacer hands over as frames are drawn (P6)', async () => {
  const surfaces = new Surfaces('high', bank), check = surfaces.set('check');
  let done = false;
  void surfaces.settled().then(() => (done = true));
  await paint('check@64');
  expect(done).toBe(false); // painted; no frame has handed it over yet
  await drawFrames(1, check);
  expect(done).toBe(true);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  const pair = surfaces.set('testpair'); // a set asked for later: not settled until it is in too
  let again = false;
  void surfaces.settled().then(() => (again = true));
  await paint('testpair@64');
  expect(again).toBe(false);
  await drawFrames(1, check, pair);
  expect(again).toBe(true);
});

test("one bank, one worker (P18): the page's legacy textures and the sets asked for while they paint share its worker", async () => {
  const legacy = bank.prepare(PAINT_NAMES); // main.ts, at the page's start
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  await legacy; await paint('check@64'); await drawFrames(2);
  expect(n).toEqual({ starts: 1, paints: [...PAINT_NAMES, 'check@64'], closes: 1 });
  expect(s.map.image.width).toBe(64);
});

test('a set whose painter throws is reported once and keeps its stand-in; settled() still resolves, and the worker paints the rest (P18)', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const surfaces = new Surfaces('high', bank), boom = surfaces.set('testboom'), check = surfaces.set('check');
  const standIn = boom.map.image;
  await flush(); // the tick's prepare goes: the throwing one first
  await paint('check@64'); await drawFrames(2, check);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(boom.map.image).toBe(standIn);
  expect(check.map.image.width).toBe(64);
  expect(n).toEqual({ starts: 1, paints: ['testboom@64', 'check@64'], closes: 1 }); // the worker was kept for the rest
  expect(error).toHaveBeenCalledTimes(1);
  expect(String(error.mock.calls[0][0])).toMatch(/testboom@64/);
  // Low (another key: reported once too), then High again (asked of the bank, which knows it failed: not again).
  surfaces.setQuality('low');
  await paint('check@32'); await drawFrames(2, check);
  surfaces.setQuality('high');
  await paint('check@64'); await drawFrames(2, check);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(check.map.image.width).toBe(64);
  expect(error.mock.calls.map(([m]) => /testboom@\d+/.exec(String(m))![0])).toEqual(['testboom@64', 'testboom@32']);
  expect(boom.map.image).toBe(standIn);
});

test('once the new size is in its textures, the bank lets the other size go; a fixed set keeps its one key (P18)', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), d = surfaces.set('testdata');
  await paint('check@64'); await paint('testdata@32'); await drawFrames(2, s, d);
  surfaces.setQuality('low');
  await paint('check@32');
  expect(bank.ready('check@64')).not.toBeNull(); // still what the textures hold
  await drawFrames(2, s, d);
  expect(s.map.image.width).toBe(32);
  expect(bank.ready('check@64')).toBeNull();
  expect(bank.ready('check@32')!.buffer).toBe(s.map.image.data!.buffer);
  expect(bank.ready('testdata@32')).not.toBeNull(); // the same key at both qualities
  expect(d.map.image.width).toBe(32);
  surfaces.setQuality('high'); // painted again
  await paint('check@64'); await drawFrames(2, s, d);
  expect(s.map.image.width).toBe(64);
  expect(bank.ready('check@32')).toBeNull();
  expect(n.paints).toEqual(['check@64', 'testdata@32', 'check@32', 'check@64']);
});

test("a run's end (P8): each painted texture freed on the GPU is uploaded again through the pacer by the renderer, a few a frame; nothing stacks", async () => {
  const surfaces = new Surfaces('high', bank), big = surfaces.set('testbig'), check = surfaces.set('check');
  const boom = vi.spyOn(console, 'error').mockImplementation(() => {});
  const stub = surfaces.set('testboom'); // never painted: a stand-in three uploads when it is drawn
  await paint('testbig@512'); await paint('check@64'); await drawFrames(3, big, check);
  const textures = [big.map, big.normalMap!, big.roughnessMap!, check.map, check.normalMap!, check.roughnessMap!];
  const init = vi.fn();
  for (const t of textures) t.dispose(); // no renderer yet: three uploads them again when they are drawn
  await drawFrames(3);
  surfaces.useRenderer({ initTexture: init });
  for (let run = 0; run < 3; run++) {
    init.mockClear();
    for (const t of [...textures, stub.map]) t.dispose(); // disposeObjects at a run's end
    for (const t of textures) t.dispose(); // twice: once in the queue
    expect(init).not.toHaveBeenCalled(); // not in the dispose: three frees the GPU copy after this listener
    let done = false;
    void surfaces.settled().then(() => (done = true));
    const perFrame: number[] = [];
    for (let f = 0; f < 4; f++) {
      const from = init.mock.calls.length;
      await drawFrames(1);
      perFrame.push(init.mock.calls.length - from);
    }
    expect(perFrame).toEqual([2, 4, 0, 0]); // the big set's maps cost 1 each, the checker's 0.25: never every set at once
    expect(init.mock.calls.map(([t]) => t)).toEqual(textures);
    expect(done).toBe(true);
  }
  for (const t of textures) expect((t as unknown as { _listeners: { dispose: unknown[] } })._listeners.dispose.length).toBe(1);
  expect(big.map.image.data!.length).toBe(512 * 512 * 4);
  expect(boom).toHaveBeenCalledTimes(1);
});

test("the session's surfaces: one for the session, on the session's bank (none in Node: stand-ins)", () => {
  expect(sessionSurfaces()).toBe(sessionSurfaces());
  expect(sessionSurfaces().set('check').map.image.width).toBe(1);
});
