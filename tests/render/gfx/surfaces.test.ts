import * as THREE from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { LayeredMaps } from '../../../src/render/figure/bodyMaterial';
import type { CardSet, TexelSet } from '../../../src/render/gfx/paint/pbr';
import { PEOPLE_SETS } from '../../../src/render/gfx/paint/peopleSets';
import type { Painted } from '../../../src/render/gfx/paintCache';
import { PAINT_NAMES, paintAll, type PaintKey } from '../../../src/render/gfx/painters';
import {
  SET_ANISOTROPY, Surfaces, sessionSurfaces, uploadCost, type LayeredSet, type SurfaceSet,
} from '../../../src/render/gfx/surfaces';
import { PainterError, TextureBank, UPLOADS_PER_DRAW, type BankDeps, type PaintWorker } from '../../../src/render/gfx/textureBank';
import { disposeObjects } from '../../../src/render/scene';

/** While on, testlayers' painter throws: a layered set whose paint fails at one size only. */
const layerBug = vi.hoisted(() => ({ on: false }));

// A few sets beside the checker, for this file only: a big one (its maps cost the pacer 1 each), one whose painter
// throws, a card, a set of two maps, a fixed data set, a small layered set (whose painter throws while layerBug is
// on), a layered set of two maps, and one with no layer stand-ins. The real families' sets are kept.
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
  const testlayers: TexelSet = {
    kind: 'texels', maps: 3, size: 64, height: 128, layers: 2, metres: 0.5, strength: 1, rough: 0.5, flat: [80, 80, 80],
    layerStandIns: [{ flat: [60, 60, 60], rough: 0.4 }, { flat: [100, 100, 100], rough: 0.6 }],
    paint: (u, _v, o, layer = 0) => {
      if (layerBug.on) throw new Error('this layered painter has a bug');
      o.h = u; o.r = o.g = o.b = 0.2 + 0.4 * layer;
    },
  };
  const testlayerpair: TexelSet = {
    kind: 'texels', maps: 2, size: 32, height: 64, layers: 2, metres: 1, strength: 2, rough: 0.5, flat: [70, 70, 70],
    paint: (u, _v, o) => { o.h = u; o.r = o.g = o.b = 0.3; },
  };
  const testlayerbare: TexelSet = { ...testlayers, layerStandIns: undefined };
  return {
    ...real,
    FX_CARDS: { ...real.FX_CARDS, testbig, testboom, testcard, testpair, testdata, testlayers, testlayerpair, testlayerbare },
  };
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
          return { data: paintAll(key), cached: false };
        } catch (e) {
          throw new PainterError(String(e));
        }
      },
      close: () => void n.closes++,
    };
  };
  return { worker, n };
}

beforeEach(() => {
  layerBug.on = false;
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Lets every promise of the moment run. */
const flush = (): Promise<void> => new Promise((done) => setImmediate(done));

/** A layered set's three arrays, in the order of its maps in the bytes. */
const arrays = (l: LayeredSet): THREE.DataArrayTexture[] => [l.map.value, l.normalMap.value, l.roughnessMap.value];

/**
 * Each test's own bank (on a worker that paints at once), frame queue and the helpers that drive them, made by the test
 * itself: a test that times out and goes on running reaches only its own, never the next test's. `start` makes the bank
 * from its deps: a new TextureBank, or the session's (startSessionBank), as a page starts it.
 */
function rig(start: (deps: BankDeps) => TextureBank = (deps) => new TextureBank(deps)) {
  const w = instantWorker(), n = w.n, frames: (() => void)[] = [];
  let t = 0;
  const bank = start({
    worker: w.worker, now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => frames.push(fn),
  });
  /** The bank gets the key ready (asking for it if no one has), and what waits for it hears. */
  const paint = async (key: PaintKey): Promise<void> => {
    await bank.prepare([key]);
    await flush();
  };
  /** `count` animation frames, each a draw of the sets `shown` (three calls onUpdate on what it uploads). */
  const drawFrames = async (count: number, ...shown: (SurfaceSet | LayeredSet)[]): Promise<void> => {
    for (let i = 0; i < count; i++) {
      for (const fn of frames.splice(0)) fn();
      for (const s of shown) {
        for (const t of 'layers' in s ? arrays(s) : [s.map, s.normalMap, s.roughnessMap]) t?.onUpdate?.(t);
      }
      await flush();
    }
  };
  return { bank, n, frames, paint, drawFrames };
}

const bytesOf = (t: THREE.Texture): number[] => [...(t.image as { data: Uint8Array }).data];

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
  const { bank, paint, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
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

test("#114: new bytes go into a fresh GPU texture, never one the queued draws use: each texture's dispose comes just before its upload; High's 1024² map goes alone in its draw", async () => {
  // Lane kit-alloc's finding for the 357 to 410 ms texSubImage2D in the uncapped bench on High: the upload writes into a
  // GL texture three made a moment before (dispose frees the old one; initTexture makes this size's, then fills it),
  // so it is not an implicit sync on a texture in use. The trace has the wait in Chrome's client, under the upload:
  // CommandBufferProxyImpl::WaitForToken, 368.5 ms (tokens 2126 to 2168): the 4 MB of bytes need room in its transfer
  // buffer, which frees only as the deep uncapped queue ahead drains. A cure stages the bytes (row bands into a pixel
  // buffer over frames, then one GPU-side copy); this pins what it starts from.
  const { bank, paint, drawFrames } = rig();
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), log: string[] = [];
  const maps: THREE.Texture[] = [s.map, s.normalMap!, s.roughnessMap!], name = (t: THREE.Texture) => `map ${maps.indexOf(t)}`;
  for (const t of maps) t.addEventListener('dispose', () => log.push(`dispose ${name(t)}`));
  surfaces.useRenderer({ initTexture: (t: THREE.Texture) => { log.push(`upload ${name(t)} ${(t.image as { width: number }).width}`); t.onUpdate?.(t); } });
  await paint('check@64'); await drawFrames(4);
  expect(log).toEqual(['dispose map 0', 'upload map 0 64', 'dispose map 1', 'upload map 1 64', 'dispose map 2', 'upload map 2 64']);
  // A High maze set's map is 1024 x 1024, 4 MB: it costs 4 of a draw's 2, so it is the draw's one upload.
  expect(uploadCost(1024, 1024)).toBe(4);
  expect(uploadCost(1024, 1024)).toBeGreaterThan(UPLOADS_PER_DRAW);
});

test('High, Low, High in separate ticks while the first landing waits in the pacer: only the last landing is taken, each texture once', async () => {
  const { bank, paint, drawFrames } = rig();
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
  const { frames, paint, drawFrames } = rig();
  const asked: { key: PaintKey; done: (d: Painted) => void }[] = [];
  const worker = (): PaintWorker => ({ paint: (key) => new Promise((done) => asked.push({ key, done })), close() {} });
  let t = 0;
  const held = new TextureBank({
    worker, now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => frames.push(fn),
  });
  const inWorker = async (key: PaintKey): Promise<void> => {
    while (!asked.some((a) => a.key === key)) await flush();
  };
  const answer = async (key: PaintKey): Promise<void> => {
    await inWorker(key);
    asked.find((a) => a.key === key)!.done({ data: paintAll(key), cached: false });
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
  const { bank, paint, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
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
  const { bank, n, paint, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  await paint('check@64'); await drawFrames(4); s.map.dispose();
  expect(s.map.image.data!.length).toBe(64 * 64 * 4);
});

test('sets asked for in one tick go to the bank in one prepare, at the quality in force when it goes (P6)', async () => {
  const { bank, n, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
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
  const { bank, n, paint, drawFrames } = rig();
  const legacy = bank.prepare(PAINT_NAMES); // main.ts, at the page's start
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  await legacy; await paint('check@64'); await drawFrames(2);
  expect(n).toEqual({ starts: 1, paints: [...PAINT_NAMES, 'check@64'], closes: 1 });
  expect(s.map.image.width).toBe(64);
});

test('a set whose painter throws is reported once and keeps its stand-in; settled() still resolves, and the worker paints the rest (P18)', async () => {
  const { bank, n, paint, drawFrames } = rig();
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
  const { bank, n, paint, drawFrames } = rig();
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
  const { bank, paint, drawFrames } = rig();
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

// ---- Layered sets: layers(), each map of a set's tiles as one texture array ------------------------------------------

const attire = PEOPLE_SETS.attire as TexelSet;

/** Every texture each map of a layered set is set up as, stand-in or painted. */
function expectSetUp(l: LayeredSet): void {
  for (const t of arrays(l)) {
    expect(t).toBeInstanceOf(THREE.DataArrayTexture);
    expect([t.wrapS, t.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
    expect(t.generateMipmaps).toBe(true);
    expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(t.magFilter).toBe(THREE.LinearFilter);
    expect(t.anisotropy).toBe(SET_ANISOTROPY);
  }
  expect(arrays(l).map((t) => t.colorSpace)).toEqual([THREE.SRGBColorSpace, THREE.NoColorSpace, THREE.NoColorSpace]);
}

/** The holders and the arrays they hold are the ones `l` had when `pinned` was taken. */
function expectPinned(l: LayeredSet, pinned: readonly unknown[]): void {
  const now = [l.map, l.normalMap, l.roughnessMap, ...arrays(l)];
  now.forEach((o, i) => expect(o).toBe(pinned[i]));
}
const pin = (l: LayeredSet): unknown[] => [l.map, l.normalMap, l.roughnessMap, ...arrays(l)];

test("a layered set stands in as 1 x 1 x 5, each layer at its own painted mean, and is the same object every time", async () => {
  const surfaces = new Surfaces('high', null), l = surfaces.layers('attire');
  const asMaps: LayeredMaps = l; // the body material (render/figure/bodyMaterial) takes it as it is: the typecheck holds the two together
  expect(asMaps).toBe(l);
  expect(surfaces.layers('attire')).toBe(l);
  expect([l.layers, l.metres]).toEqual([5, 0.25]);
  expectSetUp(l);
  for (const t of arrays(l)) {
    expect([t.image.width, t.image.height, t.image.depth]).toEqual([1, 1, 5]);
    expect(t.version).toBeGreaterThan(0); // marked for its first upload
  }
  // Skin, hair, weave, twill and leather, each at its own means (layerStandIns), not the set's one flat colour: nothing
  // pops as the paint lands.
  const [map, normal, rough] = arrays(l);
  expect(bytesOf(map)).toEqual([241, 238, 236, 255, 244, 244, 244, 255, 223, 223, 223, 255, 234, 234, 234, 255, 240, 240, 240, 255]);
  expect(bytesOf(map)).toEqual(attire.layerStandIns!.flatMap((s) => [...s.flat, 255]));
  expect(bytesOf(normal)).toEqual([0, 1, 2, 3, 4].flatMap(() => [128, 128, 255, 255]));
  expect(bytesOf(rough)).toEqual([141, 128, 227, 227, 160].flatMap((ro) => [ro, ro, ro, 255]));
  expect(bytesOf(rough).filter((_, i) => i % 4 === 0)).toEqual(attire.layerStandIns!.map((s) => Math.round(s.rough * 255)));
  // S5: with no bank it keeps its stand-ins, whatever the quality.
  const pinned = pin(l);
  surfaces.setQuality('low');
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expectPinned(surfaces.layers('attire'), pinned);
  expect(map.image.width).toBe(1);
});

test("painted, each map is a 512 x 512 x 5 array that views the bank's bytes: the same holders and arrays, a new image", async () => {
  const { bank, paint, drawFrames } = rig();
  const surfaces = new Surfaces('high', bank), l = surfaces.layers('attire'), init = threeInit();
  surfaces.useRenderer({ initTexture: init });
  const pinned = pin(l), versions = arrays(l).map((t) => t.version);
  let done = false;
  void surfaces.settled().then(() => (done = true));
  await paint('attire@512');
  expect(done).toBe(false); // painted; no frame has handed it over yet
  await drawFrames(3); // a map a frame (each costs the pacer 5), uploaded as it takes its bytes
  expect(done).toBe(true);
  expect(init.mock.calls.map(([t]) => t)).toEqual(arrays(l));
  // A landing changes each array's image (and marks it for upload), never a holder's value: no material sees a new texture.
  expect(surfaces.layers('attire')).toBe(l);
  expectPinned(l, pinned);
  expectSetUp(l);
  const bytes = bank.ready('attire@512')!, part = 512 * 2560 * 4;
  arrays(l).forEach((t, i) => {
    expect(t.version).toBeGreaterThan(versions[i]);
    expect([t.image.width, t.image.height, t.image.depth]).toEqual([512, 512, 5]);
    const data = t.image.data as Uint8Array;
    expect(data.buffer).toBe(bytes.buffer); // a view, not a copy
    expect([data.byteOffset, data.length]).toEqual([i * part, part]);
  });
  expect(arrays(l).map((t) => t.image.data!.byteOffset)).toEqual([0, 512 * 2560 * 4, 2 * 512 * 2560 * 4]);
});

test('Texture quality Low swaps every holder to 256 x 256 x 5; the holders are the same objects', async () => {
  const { bank, n, paint, drawFrames } = rig();
  const surfaces = new Surfaces('high', bank), l = surfaces.layers('attire'), pinned = pin(l);
  await paint('attire@512'); await drawFrames(6, l); // no renderer: the draw that shows it uploads it
  expect(arrays(l).map((t) => t.image.width)).toEqual([512, 512, 512]);
  surfaces.setQuality('low');
  await paint('attire@256');
  expect(bank.ready('attire@512')).not.toBeNull(); // still what the arrays hold
  await drawFrames(6, l);
  expect(surfaces.layers('attire')).toBe(l);
  expectPinned(l, pinned);
  expectSetUp(l);
  const low = bank.ready('attire@256')!, part = 256 * 1280 * 4;
  arrays(l).forEach((t, i) => {
    expect([t.image.width, t.image.height, t.image.depth]).toEqual([256, 256, 5]);
    expect(t.image.data!.buffer).toBe(low.buffer);
    expect([t.image.data!.byteOffset, t.image.data!.length]).toEqual([i * part, part]);
  });
  expect(bank.ready('attire@512')).toBeNull(); // P18: High's bytes let go once Low's are in
  await expect(surfaces.settled()).resolves.toBeUndefined();
  // And back to High, painted again into the same arrays.
  surfaces.setQuality('high');
  await paint('attire@512'); await drawFrames(6, l);
  expectPinned(l, pinned);
  expect(arrays(l).map((t) => [t.image.width, t.image.height, t.image.depth])).toEqual([[512, 512, 5], [512, 512, 5], [512, 512, 5]]);
  expect(bank.ready('attire@256')).toBeNull();
  expect(n.paints).toEqual(['attire@512', 'attire@256', 'attire@512']);
}, 15_000);

test('layers() of a set with no layers, or of no set, throws; so does set() of a layered set, and neither asks the bank for anything', async () => {
  const { bank } = rig();
  const prepare = vi.spyOn(bank, 'prepare');
  const surfaces = new Surfaces('high', bank);
  expect(() => surfaces.layers('check')).toThrow(/check has no layers/);
  expect(() => surfaces.layers('testcard')).toThrow(/testcard has no layers/);
  expect(() => surfaces.layers('nosuch')).toThrow(/nosuch/);
  expect(() => surfaces.layers('testlayerpair')).toThrow(/testlayerpair has 2 maps/); // a LayeredSet holds three
  expect(() => surfaces.layers('testlayerbare')).toThrow(/testlayerbare has 2 layers and 0 layer stand-ins/);
  // Not one 2D texture of 512 x 2560, its tiles mipmapped into each other.
  expect(() => surfaces.set('attire')).toThrow(/attire has 5 layers/);
  await flush();
  expect(prepare).not.toHaveBeenCalled();
  // The same once each is made.
  const check = surfaces.set('check'), l = surfaces.layers('attire');
  expect(() => surfaces.layers('check')).toThrow(/check has no layers/);
  expect(() => surfaces.set('attire')).toThrow(/attire has 5 layers/);
  expect(surfaces.set('check')).toBe(check);
  expect(surfaces.layers('attire')).toBe(l);
  await flush();
  expect(prepare.mock.calls).toEqual([[['check@64', 'attire@512']]]);
});

test("an array costs the pacer w × h × depth / 512²: attire's maps 5 each at High (one a frame), 1.25 at Low, and as much again if something frees them on the GPU", async () => {
  const { bank, paint, drawFrames } = rig();
  expect([uploadCost(512, 512, 5), uploadCost(256, 256, 5), uploadCost(1, 1, 5), uploadCost(512, 512)]).toEqual([5, 1.25, 0.25, 1]);
  const add = vi.spyOn(bank.uploads, 'add');
  const surfaces = new Surfaces('high', bank), l = surfaces.layers('attire'), init = threeInit();
  surfaces.useRenderer({ initTexture: init });
  for (const t of arrays(l)) t.dispose(); // a stand-in of one texel a layer: three uploads it when it is next drawn
  expect(add).not.toHaveBeenCalled();
  const uploadsPerFrame = async (count: number): Promise<number[]> => {
    const out: number[] = [];
    for (let f = 0; f < count; f++) {
      const from = init.mock.calls.length;
      await drawFrames(1);
      out.push(init.mock.calls.length - from);
    }
    return out;
  };
  await paint('attire@512');
  expect(add.mock.calls.map(([, cost]) => cost)).toEqual([5, 5, 5]); // the first landing: 5 layers a map
  expect(await uploadsPerFrame(4)).toEqual([1, 1, 1, 0]); // each over a draw's budget of 2: alone in its frame
  add.mockClear();
  init.mockClear();
  for (const t of arrays(l)) t.dispose(); // freed on the GPU (no run's end does: they are the session's)
  expect(add.mock.calls.map(([, cost]) => cost)).toEqual([5, 5, 5]); // not 1, as 512 x 512 alone would cost
  expect(await uploadsPerFrame(4)).toEqual([1, 1, 1, 0]);
  expect(init.mock.calls.map(([t]) => t)).toEqual(arrays(l));
  add.mockClear();
  surfaces.setQuality('low');
  await paint('attire@256');
  expect(add.mock.calls.map(([, cost]) => cost)).toEqual([1.25, 1.25, 1.25]);
  expect(await uploadsPerFrame(4)).toEqual([1, 1, 1, 0]); // 2.5 for two is over 2: one a frame still
  add.mockClear();
  for (const t of arrays(l)) t.dispose();
  expect(add.mock.calls.map(([, cost]) => cost)).toEqual([1.25, 1.25, 1.25]);
}, 15_000);

test("a layered set is the session's and stays on the GPU from run to run: a run's end (disposeObjects) frees a set's maps through the material that wears them, never the arrays in its shader's uniforms", async () => {
  const { bank, paint, drawFrames } = rig();
  const surfaces = new Surfaces('high', bank), l = surfaces.layers('attire'), s = surfaces.set('check'), init = threeInit();
  surfaces.useRenderer({ initTexture: init });
  await paint('attire@512'); await paint('check@64'); await drawFrames(5);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  const pinned = pin(l), freed: THREE.Texture[] = [];
  for (const t of [s.map, s.normalMap!, s.roughnessMap!, ...arrays(l)]) t.addEventListener('dispose', () => freed.push(t));
  // A material made as the people's body material is: a set's maps its own, the arrays in its shader's uniforms.
  const m = new THREE.MeshPhysicalMaterial({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap });
  const uniforms = { uAttireMap: l.map, uAttireNormal: l.normalMap, uAttireRough: l.roughnessMap };
  m.onBeforeCompile = (shader) => void Object.assign(shader.uniforms, uniforms);
  init.mockClear();
  disposeObjects(new THREE.Mesh(new THREE.BoxGeometry(), m)); // the run's end, on the scene
  expect(freed).toHaveLength(3);
  [s.map, s.normalMap, s.roughnessMap].forEach((t, i) => expect(freed[i]).toBe(t)); // the set's maps; not the arrays
  await drawFrames(3);
  expect(init.mock.calls.map(([t]) => t)).toEqual([s.map, s.normalMap, s.roughnessMap]); // only they go up again
  // The arrays were never freed: the same holders and arrays hold the same bytes, with nothing to upload again.
  expectPinned(l, pinned);
  for (const t of arrays(l)) {
    expect(t.image.data!.buffer).toBe(bank.ready('attire@512')!.buffer);
    expect([t.image.width, t.image.height, t.image.depth]).toEqual([512, 512, 5]);
  }
});

test("a layered set whose paint fails at the new size is reported once and keeps what it shows: the other size's bytes are not let go, and the holders keep their arrays (P18)", async () => {
  const { bank, n, paint, drawFrames } = rig();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const surfaces = new Surfaces('high', bank), l = surfaces.layers('testlayers'), pinned = pin(l);
  await paint('testlayers@64'); await drawFrames(4, l);
  const high = bank.ready('testlayers@64')!, part = 64 * 128 * 4;
  const shows = (): void => {
    expectPinned(l, pinned);
    arrays(l).forEach((t, i) => {
      expect([t.image.width, t.image.height, t.image.depth]).toEqual([64, 64, 2]);
      expect(t.image.data!.buffer).toBe(high.buffer);
      expect(t.image.data!.byteOffset).toBe(i * part);
    });
  };
  shows();
  layerBug.on = true;
  surfaces.setQuality('low');
  await flush(); await drawFrames(4, l); // the tick's prepare goes, and the paint throws
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(error).toHaveBeenCalledTimes(1);
  expect(String(error.mock.calls[0][0])).toMatch(/testlayers@32/);
  expect(bank.ready('testlayers@64')).toBe(high); // not let go: it is what the arrays show
  shows();
  // Back to High, what it shows: nothing is painted or taken again.
  surfaces.setQuality('high');
  await flush(); await drawFrames(4, l);
  shows();
  expect(n.paints).toEqual(['testlayers@64', 'testlayers@32']);
  // A first paint that fails keeps the stand-ins, each layer at its own means.
  const low = new Surfaces('low', bank), fl = low.layers('testlayers');
  await flush(); await drawFrames(4, fl);
  await expect(low.settled()).resolves.toBeUndefined();
  expect(arrays(fl).map((t) => [t.image.width, t.image.height, t.image.depth])).toEqual([[1, 1, 2], [1, 1, 2], [1, 1, 2]]);
  expect(bytesOf(fl.map.value)).toEqual([60, 60, 60, 255, 100, 100, 100, 255]);
  expect(error).toHaveBeenCalledTimes(2);
});

test("the session's surfaces: one for the session, on the session's bank (none in Node: stand-ins)", () => {
  expect(sessionSurfaces()).toBe(sessionSurfaces());
  expect(sessionSurfaces().set('check').map.image.width).toBe(1);
  expect(sessionSurfaces().layers('attire')).toBe(sessionSurfaces().layers('attire'));
  expect(sessionSurfaces().layers('attire').map.value.image.depth).toBe(5);
});

/**
 * The session's modules, fresh, as a page finds them as it loads: no session surfaces and no session bank yet. This
 * file's mocks stay (vi.resetModules keeps them).
 */
async function freshSession() {
  vi.resetModules();
  return {
    ...await import('../../../src/render/gfx/surfaces'),
    ...await import('../../../src/render/gfx/textureBank'),
  };
}

test("the session's surfaces made before the session's bank (an exhibit's material built at its import) take the bank at the look page's set-up: what they handed out is painted, at the page's quality", async () => {
  const s = await freshSession();
  // At the import of the look page's exhibits (mazelook.ts's eager glob), before its set-up: no bank yet, a stand-in.
  const early = s.sessionSurfaces().set('check');
  expect(early.map.image.width).toBe(1);
  // The page's set-up, in mazelook.ts's order (baselook.ts's is the same): the session's bank, then the session's
  // surfaces at the preset's Texture quality, and the renderer.
  const { bank, n, drawFrames } = rig(s.startSessionBank);
  const surfaces = s.sessionSurfaces();
  surfaces.setQuality('low');
  surfaces.useRenderer({ initTexture: threeInit() });
  await flush();
  expect(n.paints, 'the session\'s surfaces asked the bank themselves').toEqual(['check@32']);
  await drawFrames(4);
  await expect(surfaces.settled()).resolves.toBeUndefined();
  expect(surfaces.set('check')).toBe(early); // the same objects, now the bank's real bytes
  for (const t of [early.map, early.normalMap!, early.roughnessMap!]) {
    expect([t.image.width, t.image.height]).toEqual([32, 32]);
    expect(t.image.data!.buffer).toBe(bank.ready('check@32')!.buffer);
  }
  expect(n.paints).toEqual(['check@32']); // High's size was never painted: the page's quality came in the same task
});

test("the session's surfaces made before the session's bank take it at the game's set-up too (main.ts: the bank, then followTextureQuality on them)", async () => {
  const s = await freshSession();
  const early = s.sessionSurfaces().set('check');
  const { bank, n, drawFrames } = rig(s.startSessionBank);
  // The follower's own bulk prepare of the drawn sets goes to a stand-in for the bank: what is pinned here is the sets
  // the session's surfaces had handed out before the bank was started.
  const bulk: PaintKey[][] = [];
  const graphics = { chosen: () => ({ textures: 'low' as const }), subscribe: () => () => {} };
  s.followTextureQuality(graphics, s.sessionSurfaces(), { prepare: async (keys) => void bulk.push([...keys]), withdraw: () => false });
  s.sessionSurfaces().useRenderer({ initTexture: threeInit() });
  await flush();
  expect(n.paints, 'the session\'s surfaces asked the bank themselves').toEqual(['check@32']);
  await drawFrames(4);
  await expect(s.sessionSurfaces().settled()).resolves.toBeUndefined();
  expect(early.map.image.width).toBe(32);
  expect(early.map.image.data!.buffer).toBe(bank.ready('check@32')!.buffer);
  expect(n.paints).toEqual(['check@32']);
  expect(bulk).toHaveLength(1);
});

test("a session's surfaces made with no bank ever started keep their stand-ins (Node, the line-up: S5), and one made on a bank keeps it", async () => {
  const s = await freshSession();
  const early = s.sessionSurfaces().set('check');
  s.sessionSurfaces().setQuality('low');
  await flush();
  expect(early.map.image.width).toBe(1);
  await expect(s.sessionSurfaces().settled()).resolves.toBeUndefined();
  // Started, then started again (a test's second bank): the session's surfaces stay on the first.
  const { bank, n, drawFrames } = rig(s.startSessionBank);
  s.sessionSurfaces().useRenderer({ initTexture: threeInit() });
  await flush();
  expect(n.paints, 'the session\'s surfaces asked the bank themselves').toEqual(['check@32']);
  await drawFrames(4);
  const again = rig(s.startSessionBank);
  s.sessionSurfaces().setQuality('high');
  await flush();
  expect(n.paints).toEqual(['check@32', 'check@64']);
  await drawFrames(4);
  await again.drawFrames(4);
  expect(early.map.image.data!.buffer).toBe(bank.ready('check@64')!.buffer);
  expect(n.paints).toEqual(['check@32', 'check@64']);
  expect(again.n.paints).toEqual([]);
});
