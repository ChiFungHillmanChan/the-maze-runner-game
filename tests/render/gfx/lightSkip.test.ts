import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LIGHT_SKIP_MARK, skipDarkPointLights } from '../../../src/render/gfx/lightSkip';

// The point lights' direct lighting runs only for a light that reaches the pixel (render/gfx/lightSkip).

const chunk = (): string => (THREE.ShaderChunk as unknown as Record<string, string>).lights_fragment_begin;

test('three\'s chunk is patched once, on import: the point lights\' one RE_Direct is inside a visible test', () => {
  const c = chunk();
  expect(c.split(LIGHT_SKIP_MARK)).toHaveLength(2);
  const point = c.slice(c.indexOf('#if ( NUM_POINT_LIGHTS > 0 )'), c.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )'));
  expect(point).toMatch(/if \( directLight\.visible \) \{ \/\* lightSkip \*\/\s*RE_Direct\( directLight,[^;]*;\s*\}/);
  expect(skipDarkPointLights(c)).toBe(c); // a second pass changes nothing
});

test('the other lights\' loops are left as three wrote them', () => {
  const c = chunk();
  const rest = c.slice(c.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )'));
  expect(rest).not.toContain(LIGHT_SKIP_MARK);
  expect(c.slice(0, c.indexOf('#if ( NUM_POINT_LIGHTS > 0 )'))).not.toContain(LIGHT_SKIP_MARK);
});

test('a patch that puts a line before every RE_Direct (the stone\'s, the Husk\'s) lands inside the skip', () => {
  const c = chunk().replaceAll('RE_Direct( directLight,', 'directLight.color *= 0.5;\n\t\tRE_Direct( directLight,');
  expect(c).toMatch(/if \( directLight\.visible \) \{ \/\* lightSkip \*\/\s*directLight\.color \*= 0\.5;\s*RE_Direct\( directLight,[^;]*;\s*\}/);
});

test('a chunk with no point-light loop is refused, never half patched', () => {
  expect(() => skipDarkPointLights('void main() {}')).toThrow(/no point-light loop/);
});
