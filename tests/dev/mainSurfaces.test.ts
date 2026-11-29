import { expect, test } from 'vitest';
import { source } from './mainPages';

// The game hands Surfaces the renderer so textures upload a few a frame off screen, and holds those uploads while the
// graphics test measures. main.ts is read as text: it builds the whole page, so it cannot run in Node.
test('main.ts gives Surfaces the renderer after the renderer and bank exist, and holds uploads before the load test can start', () => {
  const main = source('main.ts');
  const at = (text: string) => {
    const i = main.indexOf(text);
    expect(i, text).toBeGreaterThan(-1);
    expect(main.indexOf(text, i + 1), `${text} once`).toBe(-1);
    return i;
  };
  const useRenderer = at('sessionSurfaces().useRenderer(renderer)');
  const hold = at('textureBank.holdUploadsWhile(');
  expect(useRenderer).toBeGreaterThan(at('createRenderer('));
  expect(useRenderer).toBeGreaterThan(at('startSessionBank('));
  expect(hold).toBeGreaterThan(at('createGraphicsFlow('));
  expect(hold).toBeLessThan(at('armLoadTest('));
  expect(main.slice(hold, main.indexOf(');', hold))).toContain('flow.testing');
  expect(main).toMatch(/import \{[^}]*\bsessionSurfaces\b[^}]*\} from '\.\/render\/gfx\/surfaces'/);
});

test("main.ts follows the chosen Texture quality from the page's start, behind the painted textures and after the lowering", () => {
  const main = source('main.ts');
  const at = (text: string) => {
    const i = main.indexOf(text);
    expect(i, text).toBeGreaterThan(-1);
    expect(main.indexOf(text, i + 1), `${text} once`).toBe(-1);
    return i;
  };
  // Surfaces and the bank's paints of the sets the game draws follow the quality chosen, now and at each change of it
  // (gfx/surfaces followTextureQuality, whose own test pins what it asks); and nothing in main asks Surfaces before it.
  const follow = at('followTextureQuality(graphics, sessionSurfaces(), textureBank);');
  expect(main.indexOf('sessionSurfaces()')).toBeGreaterThan(follow); // its own call is the first
  expect(main).not.toMatch(/\bsetKeys\(/); // the bulk prepare of every set is gone (ruling R12-1)
  expect(main).not.toMatch(/\.setQuality\(/); // Texture quality reaches Surfaces through the follower and the scene only
  // In the same task as the painted textures' prepare, after it, so the one queue paints those first ...
  expect(follow).toBeGreaterThan(at('void textureBank.prepare(PAINT_NAMES)'));
  // ... and once the chip, the crash guard and a software chip's cap have chosen what this session draws.
  for (const lowering of ['graphics.chipRead(', 'graphics.lowerOne(', "graphics.setAuto({ renderer: rendererName, preset: 'low'", "graphics.capSession('low')"]) {
    expect(follow, lowering).toBeGreaterThan(at(lowering));
  }
  expect(main.slice(at('void textureBank.prepare(PAINT_NAMES)'), follow)).not.toMatch(/\bawait\b/);
  expect(main).toMatch(/import \{[^}]*\bfollowTextureQuality\b[^}]*\} from '\.\/render\/gfx\/surfaces'/);
});
