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
