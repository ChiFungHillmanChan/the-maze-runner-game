import { expect, test } from 'vitest';
import { GraphicsController } from '../../../src/render/gfx/controller';
import { DRAWN_SETS, setKey, type Quality } from '../../../src/render/gfx/paint/sets';
import { paintShape, type PaintKey } from '../../../src/render/gfx/painters';
import { loadGraphics, type Device } from '../../../src/render/gfx/settings';
import { Surfaces, followTextureQuality } from '../../../src/render/gfx/surfaces';
import { TextureBank } from '../../../src/render/gfx/textureBank';

// Page start's Texture quality, followed (ruling R12-1, fix round 1's I2): main.ts hands the session's controller,
// surfaces and bank to followTextureQuality once the chip and the crash guard have had their say. These are the cases
// it is there for: a first start that guesses Medium (High's textures) and is then lowered before any run.

const desk: Device = { touch: false, shortSide: 1080 };
/**
 * The sets the game draws (DRAWN_SETS: the shaft's plate first, then the people's attire, then the base's) at `q`: what
 * page start prepares.
 */
const drawn = (q: Quality): PaintKey[] => DRAWN_SETS.map((n) => setKey(n, q));
/** The first of them at `q`, the first page start paints: the shaft's plate (stage 5 Part C's PC10). */
const first = (q: Quality): PaintKey => drawn(q)[0];
const CHIP = 'Test GPU';

/** A bank on a worker that answers at once with the key's size of zeros, recording what it paints and every prepare. */
function rig() {
  const paints: PaintKey[] = [], prepared: PaintKey[][] = [];
  let t = 0;
  const bank = new TextureBank({
    worker: () => ({
      paint: async (key) => {
        paints.push(key);
        const { w, h, maps } = paintShape(key);
        return { data: new Uint8Array(w * h * 4 * maps), cached: false };
      },
      close: () => {},
    }),
    now: () => (t += 1), rest: () => Promise.resolve(), frame: () => {},
  });
  const prepare = bank.prepare.bind(bank);
  bank.prepare = (keys) => {
    prepared.push([...keys]);
    return prepare(keys);
  };
  return { bank, paints, prepared };
}

/** Lets every promise of the moment run (the bank's queue, and Surfaces' one ask at the end of a tick). */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise<void>((go) => setImmediate(go));
};

/** A first start on Auto whose guess is Medium, as on an integrated chip: High's textures until it is lowered. */
const firstStartOnMedium = () =>
  new GraphicsController(null, loadGraphics(null, desk, 'auto', 'medium'), desk, () => 'medium', () => undefined);

test('a chosen preset changed from Medium to Low before any run makes Surfaces Low and asks attire@256', async () => {
  const { bank, paints, prepared } = rig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  expect(c.chosen().textures).toBe('high');
  followTextureQuality(c, surfaces, bank);
  expect(prepared).toEqual([drawn('high')]); // page start: the sets the game draws, at Medium's (High's) textures
  c.choose('low'); // the title's menu, the first-start card or a harness's preset, before a run
  expect(prepared.at(-1)).toEqual(drawn('low'));
  await flush();
  // The first run's ask is Low's key, already painted: Surfaces is at Low, and nothing asks High's size again. High's,
  // still queued when the choice came, was withdrawn: never painted.
  surfaces.layers('attire');
  await flush();
  expect(prepared.at(-1)).toEqual(['attire@256']);
  expect(paints).toEqual(drawn('low')); // every one of Low's, the shaft's plate first; none of High's
  expect(bank.ready('attire@256')!.length).toBe(256 * 1280 * 4 * 3);
});

test("the load test's Low on a first start reaches Surfaces and the bank before a run asks", async () => {
  const { bank, paints, prepared } = rig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  followTextureQuality(c, surfaces, bank);
  c.setAuto({ renderer: CHIP, preset: 'low', measured: [] }); // what main.ts's load test does when it picks Low
  expect(c.chosen().textures).toBe('low');
  expect(prepared).toEqual([drawn('high'), drawn('low')]);
  surfaces.layers('attire');
  await flush();
  expect(prepared.at(-1)).toEqual(['attire@256']); // asked at Low, not High
  expect(paints).toEqual(drawn('low')); // the shaft's plate at 256 first, then attire@256 and the base's at Low; none of High's
});

/** A bank whose worker holds each paint until answered (answer(i)), recording what it paints. */
function heldRig() {
  const paints: PaintKey[] = [], held: (() => void)[] = [];
  let t = 0;
  const bank = new TextureBank({
    worker: () => ({
      paint: (key) => new Promise((done) => {
        paints.push(key);
        const { w, h, maps } = paintShape(key);
        held.push(() => done({ data: new Uint8Array(w * h * 4 * maps), cached: false }));
      }),
      close: () => {},
    }),
    now: () => (t += 1), rest: () => Promise.resolve(), frame: () => {},
  });
  return { bank, paints, answer: (i: number) => held[i]() };
}

test("a weak first start: Medium's queued first set at 512 is withdrawn when the load test picks Low, so Low's are the next paints", async () => {
  const { bank, paints, answer } = heldRig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  void bank.prepare(['groove']); // main.ts's painted textures, still in the worker
  await flush();
  followTextureQuality(c, surfaces, bank);
  await flush();
  expect(paints).toEqual(['groove']); // the shaft's plate at 512 queued behind it
  c.setAuto({ renderer: CHIP, preset: 'low', measured: [] });
  answer(0);
  await flush();
  expect(paints).toEqual(['groove', first('low')]); // High's never begun
  answer(1);
  await flush();
  expect(paints).toEqual(['groove', first('low'), 'attire@256']); // then the attire, at Low
  answer(2);
  await flush();
  surfaces.layers('attire'); // the first run asks Low's: in hand
  await flush();
  expect(paints.slice(0, 3)).toEqual(['groove', first('low'), 'attire@256']);
  expect(paints.slice(2)).toEqual(drawn('low').slice(1, paints.length - 1)); // then the base's, at Low
  expect(paints.some((k) => k.endsWith('@512'))).toBe(false);
  expect(bank.ready(first('high'))).toBeNull();
  expect(bank.ready('attire@512')).toBeNull();
  expect(bank.ready('attire@256')!.length).toBe(256 * 1280 * 4 * 3);
});

test('a paint already in the worker when the quality changes finishes, and is kept; the new size is painted after it', async () => {
  const { bank, paints, answer } = heldRig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  followTextureQuality(c, surfaces, bank);
  await flush();
  expect(paints).toEqual([first('high')]); // begun
  c.choose('low');
  answer(0);
  await flush();
  expect(paints).toEqual([first('high'), first('low')]);
  expect(bank.ready(first('high'))).not.toBeNull(); // finished, not dropped: a change back to High needs no paint
  c.choose('high'); // back before Low's is in: Low's is at work, so it finishes too
  answer(1);
  await flush();
  // The first set at 512 is not painted again; High's first set not yet painted (the attire) is next.
  expect(paints).toEqual([first('high'), first('low'), drawn('high')[1]]);
});

test("a run at High asking for attire@512 keeps it: the change withdraws only what nothing asks for", async () => {
  const { bank, paints, answer } = heldRig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  void bank.prepare(['groove']);
  await flush();
  const other = new Surfaces('high', bank); // a holder of the set at High that the change does not reach
  other.layers('attire');
  followTextureQuality(c, surfaces, bank);
  c.choose('low');
  answer(0);
  await flush();
  expect(paints).toEqual(['groove', 'attire@512']); // still asked for: painted
});

test('a change to anything but the chosen Texture quality does nothing, and the unsubscribe stops it', () => {
  const { bank, prepared } = rig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  const stop = followTextureQuality(c, surfaces, bank);
  c.set('showFps', true);
  c.set('shadows', 'low');
  c.choose('high'); // High's textures, as Medium's: the same quality
  expect(prepared).toEqual([drawn('high')]);
  stop();
  c.choose('low');
  expect(prepared).toEqual([drawn('high')]);
});

test('with no bank (Node, or a page without one) it runs and the sets stay their stand-ins', () => {
  const c = firstStartOnMedium(), surfaces = new Surfaces('high', null);
  followTextureQuality(c, surfaces, null);
  c.choose('low');
  expect(surfaces.layers('attire').map.value.image).toMatchObject({ width: 1, height: 1 }); // its stand-ins
});
