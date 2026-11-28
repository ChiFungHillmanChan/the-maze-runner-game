import { expect, test } from 'vitest';
import { GraphicsController } from '../../../src/render/gfx/controller';
import { paintShape, type PaintKey } from '../../../src/render/gfx/painters';
import { loadGraphics, type Device } from '../../../src/render/gfx/settings';
import { Surfaces, followTextureQuality } from '../../../src/render/gfx/surfaces';
import { TextureBank } from '../../../src/render/gfx/textureBank';

// Page start's Texture quality, followed (ruling R12-1, fix round 1's I2): main.ts hands the session's controller,
// surfaces and bank to followTextureQuality once the chip and the crash guard have had their say. These are the cases
// it is there for: a first start that guesses Medium (High's textures) and is then lowered before any run.

const desk: Device = { touch: false, shortSide: 1080 };
const CHIP = 'Test GPU';

/** A bank on a worker that answers at once with the key's size of zeros, recording what it paints and every prepare. */
function rig() {
  const paints: PaintKey[] = [], prepared: PaintKey[][] = [];
  let t = 0;
  const bank = new TextureBank({
    cache: Promise.resolve(null),
    worker: () => ({
      paint: async (key) => {
        paints.push(key);
        const { w, h, maps } = paintShape(key);
        return new Uint8Array(w * h * 4 * maps);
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
  expect(prepared).toEqual([['attire@512']]); // page start: the sets the game draws, at Medium's (High's) textures
  c.choose('low'); // the title's menu, the first-start card or a harness's preset, before a run
  expect(prepared.at(-1)).toEqual(['attire@256']);
  await flush();
  // The first run's ask is Low's key, already painted: Surfaces is at Low, and nothing asks High's size again.
  surfaces.layers('attire');
  await flush();
  expect(prepared.at(-1)).toEqual(['attire@256']);
  expect(paints).toEqual(['attire@512', 'attire@256']);
  expect(bank.ready('attire@256')!.length).toBe(256 * 1280 * 4 * 3);
});

test("the load test's Low on a first start reaches Surfaces and the bank before a run asks", async () => {
  const { bank, paints, prepared } = rig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  followTextureQuality(c, surfaces, bank);
  c.setAuto({ renderer: CHIP, preset: 'low', measured: [] }); // what main.ts's load test does when it picks Low
  expect(c.chosen().textures).toBe('low');
  expect(prepared).toEqual([['attire@512'], ['attire@256']]);
  surfaces.layers('attire');
  await flush();
  expect(prepared.at(-1)).toEqual(['attire@256']); // asked at Low, not High
  expect(paints.at(-1)).toBe('attire@256');
});

test('a change to anything but the chosen Texture quality does nothing, and the unsubscribe stops it', () => {
  const { bank, prepared } = rig(), c = firstStartOnMedium(), surfaces = new Surfaces('high', bank);
  const stop = followTextureQuality(c, surfaces, bank);
  c.set('showFps', true);
  c.set('shadows', 'low');
  c.choose('high'); // High's textures, as Medium's: the same quality
  expect(prepared).toEqual([['attire@512']]);
  stop();
  c.choose('low');
  expect(prepared).toEqual([['attire@512']]);
});

test('with no bank (Node, or a page without one) it runs and the sets stay their stand-ins', () => {
  const c = firstStartOnMedium(), surfaces = new Surfaces('high', null);
  followTextureQuality(c, surfaces, null);
  c.choose('low');
  expect(surfaces.layers('attire').map.value.image).toMatchObject({ width: 1, height: 1 }); // its stand-ins
});
