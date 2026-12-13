import * as THREE from 'three';
import { expect, test } from 'vitest';
import { WIND } from '../../../src/render/gfx/wind';
import { mistMaterial } from '../../../src/render/maze/mist';
import { CANYON } from '../../../src/render/maze/stone';
import { drawCost } from '../drawCost';

// The mist sheets' material (stage 3 Task 9): the mockup's buildWisps shader on instanced quads, for Task 8's NearDetail.

test('the mist follows the canyon by reference, writes no depth and takes no fog', () => {
  const m = mistMaterial(new THREE.Texture()); expect(m.uniforms.uSheets).toBe(CANYON.uSheets); expect(m.uniforms.uDim).toBe(CANYON.uDim);
  expect(m.depthWrite).toBe(false); expect(m.transparent).toBe(true); expect(m.fog).toBe(false);
  expect(m.fragmentShader).toContain('#include <tonemapping_fragment>'); expect(m.fragmentShader.indexOf('tonemapping_fragment')).toBeLessThan(m.fragmentShader.indexOf('colorspace_fragment'));
});

test('its colour is the canyon\'s sheet colour dimmed with the scene, its strength the canyon\'s, its drift the wind\'s clock', () => {
  const noise = new THREE.Texture(), m = mistMaterial(noise);
  expect(m.uniforms.uSheetColor).toBe(CANYON.uSheetColor);
  expect(m.uniforms.uTime).toBe(WIND.uTime);
  expect(m.uniforms.tDetail.value).toBe(noise);
  expect(m.vertexShader).toContain('min(1.0, uPolish) * uDaylight');
  expect(m.fragmentShader).toContain('mix(uSheetColor, vec3(1.3, 0.97, 0.59), sun / (a + sun))');
  expect(m.fragmentShader).toContain('gl_FragColor = vec4( haze * uDim, a + sun );');
  expect(m.fragmentShader).toMatch(/float a = smoothstep\( 0\.3, 0\.78, n \) \* edge \* vFade \* uSheets;/);
  // the colour space comes last: three writes the target's (linear into the scene target, sRGB to the canvas)
  const fs = m.fragmentShader.trim();
  expect(fs.slice(fs.lastIndexOf('#include'))).toBe('#include <colorspace_fragment>\n}');
});

test('one program, one draw: FrontSide (it turns to the eye), however many sheets', () => {
  const a = mistMaterial(new THREE.Texture()), b = mistMaterial(new THREE.Texture());
  expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
  expect(a.side).toBe(THREE.FrontSide);
  const sheets = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), a, 98);
  expect(drawCost(sheets)).toEqual({ draws: 1, casting: 0, triangles: 196 });
});

test('a sheet takes its size from its instance\'s columns and its place from its translation, and turns to the eye about the vertical', () => {
  const vs = mistMaterial(new THREE.Texture()).vertexShader;
  expect(vs).toContain('mistM = modelMatrix * instanceMatrix;');
  expect(vs).toContain('vec2 size = vec2( length( mistM[ 0 ].xyz ), length( mistM[ 1 ].xyz ) );');
  expect(vs).toContain('float seed = mistHash( c );');
  expect(vs).toContain('vec3 p = c + right * ( position.x * size.x ) + vec3( 0.0, position.y * size.y, 0.0 );');
  // The right it takes keeps the quad's winding toward the eye: right × up points at the eye, so FrontSide draws it.
  expect(vs).toContain('vec3 right = normalize( vec3( toCam.z, 0.0, - toCam.x )');
  for (const toCam of [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(-0.6, 0, -0.8), new THREE.Vector3(0.3, 0, -2)]) {
    const right = new THREE.Vector3(toCam.z, 0, -toCam.x).normalize(), facing = new THREE.Vector3().crossVectors(right, new THREE.Vector3(0, 1, 0));
    expect(facing.dot(toCam)).toBeGreaterThan(0);
  }
  // buildWisps' fades: within 1.5 to 5.5 m of the eye, and to its edges
  expect(vs).toContain('vFade = smoothstep( 1.5, 5.5, length( cameraPosition - c ) );');
  const fs = mistMaterial(new THREE.Texture()).fragmentShader;
  expect(fs).toContain('float edge = smoothstep( 0.0, 0.32, vUv.x ) * smoothstep( 1.0, 0.68, vUv.x ) * smoothstep( 0.0, 0.4, vUv.y ) * smoothstep( 1.0, 0.45, vUv.y );');
  const uniforms = mistMaterial(new THREE.Texture()).uniforms;
  expect(uniforms.uSkyDir).toBe(CANYON.uSkyDir);
  expect(uniforms.uDaylight).toBe(CANYON.uDaylight);
  expect(uniforms.uPolish).toBe(CANYON.uPolish);
  expect(Object.keys(uniforms).sort()).toEqual(['tDetail', 'uDaylight', 'uDim', 'uPolish', 'uSheetColor', 'uSheets', 'uSkyDir', 'uTime']);
});
