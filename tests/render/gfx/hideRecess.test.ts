import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { N } from '../../../src/core/grid';
import { SECTORS } from '../../../src/core/sectors';
import { chunkedInstances } from '../../../src/render/chunks';
import {
  PLAIN_WEATHER, RECESS_KEY, RECESS_LOOKS, RECESS_SHADE, RECESS_VOID, SHADE_KEY, hideRecessGeometry, hideRecessMaterial, type RecessLook,
} from '../../../src/render/gfx/hideRecess';
import { MainWarm, mainKind } from '../../../src/render/gfx/mainWarm';
import { MAZE_SETS } from '../../../src/render/gfx/paint/mazeSets';
import type { TexelSet } from '../../../src/render/gfx/paint/pbr';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { acesFilmic, srgbDecode, srgbEncode } from '../../../src/render/gfx/tone';
import { fixtureLayout } from '../../../src/render/maze/pure/layout';
import { STONE_GAIN } from '../../../src/render/maze/pure/shade';
import { CANYON, layoutTexture, mazeMaterials, wallStoneOpts } from '../../../src/render/maze/stone';

const std = () => ({ uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
const compiled = (m: THREE.Material) => { const s = std(); m.onBeforeCompile(s as never, null as never); return s; };
const S = new Surfaces('high', null);
const M = mazeMaterials(S, layoutTexture(fixtureLayout().layout));
/** The lock slabs' material (render/maze.ts's LOCK_COLOR): an instanced riding stone with no instance colour. */
const LOCK = M.piece(0x8e8c88);
const lit = (look: 'plain' | 'shade' | 'stone', s: Surfaces = S): THREE.MeshStandardMaterial => hideRecessMaterial(look, RECESS_SHADE, s) as THREE.MeshStandardMaterial;
const linear = (srgb: readonly number[]): THREE.Color => new THREE.Color().setRGB(srgb[0] / 255, srgb[1] / 255, srgb[2] / 255, THREE.SRGBColorSpace);

describe('the three looks', () => {
  test('void is today\'s recess as it is: an unlit MeshBasicMaterial of 0x070605, with no patch and no key of its own', () => {
    const m = hideRecessMaterial('void', RECESS_SHADE, S) as THREE.MeshBasicMaterial;
    expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(m.color.getHex()).toBe(0x070605);
    expect(RECESS_VOID).toBe(0x070605);
    expect(m.fog).toBe(true);
    expect(m.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
    expect(m.customProgramCacheKey()).toBe(new THREE.MeshBasicMaterial().customProgramCacheKey());
  });

  test('plain, shade and stone are lit: MeshStandardMaterials that take the fog, the lights and the canyon\'s light', () => {
    for (const look of ['plain', 'shade', 'stone'] as const) {
      const m = lit(look);
      expect(m, look).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(m.fog, look).toBe(true);
      expect(m.metalness, look).toBe(0);
      const s = compiled(m);
      // The canyon's uniforms, held by reference as every stone's are: the sky's share, the bounce, the mist (uMossZone aside).
      for (const k of ['uVisMin', 'uBounce', 'uMist', 'uMistColor', 'uDim', 'uWallH'] as const) expect(s.uniforms[k], `${look} ${k}`).toBe(CANYON[k]);
      expect(s.fragmentShader, look).toContain('uBounce * ( 1.0 - skyVis ) * uDim');
      expect(s.fragmentShader, look).toContain('mix( gl_FragColor.rgb, uMistColor * uDim');
    }
  });

  test('each look is a new material each call; an unknown look throws', () => {
    for (const look of RECESS_LOOKS) expect(hideRecessMaterial(look, RECESS_SHADE, S)).not.toBe(hideRecessMaterial(look, RECESS_SHADE, S));
    expect(RECESS_LOOKS).toEqual(['plain', 'shade', 'stone', 'void']);
    expect(() => hideRecessMaterial('glass' as RecessLook, RECESS_SHADE, S)).toThrow(/glass/);
  });
});

describe('the stone', () => {
  test('stone wears the walls\' own set: the same map, normal map and third map (roughness and cavity) as the walls', () => {
    const m = lit('stone');
    expect(m.map).toBe(M.wall.map);
    expect(m.normalMap).toBe(M.wall.normalMap);
    expect(m.roughnessMap).toBe(M.wall.roughnessMap);
    expect(m.aoMap).toBe(m.roughnessMap);
    expect(m.normalScale.toArray()).toEqual(M.wall.normalScale.toArray());
    expect(m.roughness).toBe(M.wall.roughness);
  });

  test('stone is the walls\' riding stone (its own UVs, metres, in relief, weathered as a wall), reading aPart as a piece does', () => {
    const { vertexShader: v, fragmentShader: f } = compiled(lit('stone'));
    expect(v).toContain('vec2 sUv = uv;'); // the recess's ShapeGeometry UVs are metres on its face
    expect(v).toContain(`const float STONE_TILE = ${S.set('mazewall').metres}.0;`);
    expect(v).toContain('attribute float aPart;'); // hideRecessGeometry's 0: no cap, no plinth
    expect(f).toContain('vec2 pomUv(');
    expect(f).toContain('float tide = 0.8 + 1.9 * dB.g + 0.5 * dC.r;'); // the walls' rising damp
  });

  test('stone is the lock slabs\' program word for word: their key, their shaders, their maps; uniforms alone differ', () => {
    const r = compiled(lit('stone')), l = compiled(LOCK);
    expect(lit('stone').customProgramCacheKey()).toBe(LOCK.customProgramCacheKey());
    expect(lit('stone').customProgramCacheKey()).toBe(M.riding.customProgramCacheKey());
    expect(r.vertexShader).toBe(l.vertexShader);
    expect(r.fragmentShader).toBe(l.fragmentShader);
    expect(r.fragmentShader).not.toContain('uRecessShade');
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap'] as const) expect(lit('stone')[k], k).toBe(LOCK[k]);
    for (const k of ['side', 'transparent', 'alphaTest', 'vertexColors', 'flatShading', 'fog', 'normalMapType'] as const) {
      expect(lit('stone')[k], k).toBe(LOCK[k]);
    }
    expect(Object.keys(r.uniforms).sort()).toEqual(Object.keys(l.uniforms).sort());
    // Its own: the canyon cell for the run's layout, and the zones' mean moss.
    expect(r.uniforms.tLayout).not.toBe(l.uniforms.tLayout);
    expect(r.uniforms.uMossZone).not.toBe(l.uniforms.uMossZone);
  });

  test('stone is the walls\' stone without a zone\'s cast, at the hollow\'s share: grey, RECESS_SHADE of the walls\' gain', () => {
    const c = lit('stone').color;
    for (const ch of [c.r, c.g, c.b]) expect(ch).toBeCloseTo(STONE_GAIN * RECESS_SHADE, 6);
  });

  test('stone\'s moss is every zone\'s mean, the same in each slot, so no zone\'s moss stands in for the rest', () => {
    const s = compiled(lit('stone'));
    const moss = s.uniforms.uMossZone.value as THREE.Color[];
    expect(s.uniforms.uMossZone).not.toBe(CANYON.uMossZone);
    expect(moss).toHaveLength(CANYON.uMossZone.value.length);
    const mean = SECTORS.reduce((a, z) => a.add(new THREE.Color(z.mossColor)), new THREE.Color(0, 0, 0)).multiplyScalar(1 / SECTORS.length);
    for (const c of moss) for (const k of ['r', 'g', 'b'] as const) expect(c[k]).toBeCloseTo(mean[k], 6);
  });
});

describe('the plain', () => {
  test('plain has no map: the walls\' mean stone colour at the walls\' gain, darkened as the foot of a wall weathers', () => {
    const m = lit('plain');
    expect(m.map).toBeNull();
    expect(m.normalMap).toBeNull();
    expect(m.roughnessMap).toBeNull();
    const flat = linear((MAZE_SETS.mazewall as TexelSet).flat);
    for (const k of ['r', 'g', 'b'] as const) expect(m.color[k]).toBeCloseTo(flat[k] * STONE_GAIN * PLAIN_WEATHER, 6);
    expect(PLAIN_WEATHER).toBeGreaterThan(0.5); // the damp's ×0.52 is the floor of it
    expect(PLAIN_WEATHER).toBeLessThan(1);
  });

  test('plain takes the canyon\'s sky term alone: no relief, no weathering, no cap or plinth', () => {
    const { vertexShader: v, fragmentShader: f } = compiled(lit('plain'));
    expect(v).not.toContain('aPart');
    expect(f).not.toContain('vec2 pomUv(');
    expect(f).toContain('skyVis = mix( uVisMin, 1.0, pow( clamp( vWPos.y / uWallH, 0.0, 1.0 ), 0.7 ) );');
  });
});

describe('the hollow', () => {
  test('plain gets RECESS_SHADE of the light its wall gets, diffuse and specular, before the mist and the fog', () => {
    const s = compiled(lit('plain')), f = s.fragmentShader;
    expect(s.uniforms.uRecessShade.value).toBe(RECESS_SHADE);
    expect(f.match(/uniform float uRecessShade;/g)).toHaveLength(1);
    const at = f.indexOf('outgoingLight *= uRecessShade;');
    expect(at).toBeGreaterThan(f.indexOf('vec3 outgoingLight = totalDiffuse + totalSpecular'));
    expect(at).toBeLessThan(f.indexOf('#include <opaque_fragment>'));
    expect(at).toBeLessThan(f.indexOf('uMistColor * uDim'));
    expect(at).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
  });

  test('the shade is a uniform (plain\'s and shade\'s multiplier, stone\'s colour): any shade is the same program; outside (0, 1] throws', () => {
    for (const look of ['plain', 'shade', 'stone'] as const) {
      const a = hideRecessMaterial(look, 0.2, S), b = hideRecessMaterial(look, 0.45, S);
      expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
      expect(compiled(a).fragmentShader).toBe(compiled(b).fragmentShader);
      for (const bad of [0, -0.1, 1.2, Number.NaN]) expect(() => hideRecessMaterial(look, bad, S), `${look} ${bad}`).toThrow(/shade/);
    }
    expect(compiled(hideRecessMaterial('plain', 0.2, S)).uniforms.uRecessShade.value).toBe(0.2);
    expect(compiled(hideRecessMaterial('shade', 0.2, S)).uniforms.uRecessShade.value).toBe(0.2);
    expect((hideRecessMaterial('stone', 0.2, S) as THREE.MeshStandardMaterial).color.g).toBeCloseTo(STONE_GAIN * 0.2, 6);
  });

  test('RECESS_SHADE, through three\'s ACES and the sRGB encode, keeps a hollow by day and is no void (a model, not the game)', () => {
    // A grey wall shown at display level d, and the recess beside it in the same light at RECESS_SHADE of it: no mist, no
    // specular, the wall at the recess's own distance and angle. The game under the lantern at 3 m showed 'shade' at 0.50
    // of the wall crop beside it and 0.36-0.37 of the wall under it (bound 1 is scored on the latter, like for like).
    const show = (l: number): number => srgbEncode(acesFilmic([l, l, l], 1, [0, 0, 0])[1]);
    const sceneOf = (d: number): number => {
      let lo = 0, hi = 64;
      for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (show(m) < d) lo = m; else hi = m; }
      return lo;
    };
    const voidShown = show(srgbDecode(7 / 255)); // 0x070605's grey through the same tone mapping: under 1/255
    expect(voidShown).toBeLessThan(1 / 255);
    // The corridor's floor-level walls from dusk to a noon in shade: the recess shows at most 0.42 of them (bound 1: 0.45).
    for (const d of [0.15, 0.2, 0.3, 0.45]) expect(show(sceneOf(d) * RECESS_SHADE) / d, `wall ${d}`).toBeLessThanOrEqual(0.42);
    // At dusk's wall (gstrip-20's, 0.16), it shows 3/255 or more over the void (bound 2).
    expect(show(sceneOf(0.16) * RECESS_SHADE) - voidShown).toBeGreaterThanOrEqual(3 / 255);
  });
});

describe('the programs', () => {
  test('stone\'s key is the riding stone\'s, plain\'s one of its own; each the same on every call and at every texture quality', () => {
    const riding = `mz:${JSON.stringify(wallStoneOpts(S, true))}`;
    expect(riding).toBe(M.riding.customProgramCacheKey()); // wallStoneOpts is mazeMaterials' own
    expect(`mz:${JSON.stringify(wallStoneOpts(S, false))}`).toBe(M.wall.customProgramCacheKey());
    expect(lit('stone').customProgramCacheKey()).toBe(riding);
    expect(lit('plain').customProgramCacheKey()).toBe(`mz:${JSON.stringify({ weather: 'none' })}${RECESS_KEY}`);
    for (const look of ['plain', 'stone'] as const) {
      expect(lit(look, new Surfaces('low', null)).customProgramCacheKey(), look).toBe(lit(look).customProgramCacheKey());
    }
  });

  test('plain takes no key of the maze\'s stone (its shade is in no maze program); stone takes the riding stone\'s alone', () => {
    const maze = [M.wall, M.riding, M.floor, M.rock, M.stones, M.tuft, M.plant, M.leaf, LOCK].map((m) => m.customProgramCacheKey());
    expect(maze).not.toContain(lit('plain').customProgramCacheKey());
    expect(maze.filter((k) => k === lit('stone').customProgramCacheKey())).toHaveLength(2); // the riding walls' and the pieces'
    expect(lit('plain').customProgramCacheKey()).not.toBe(lit('stone').customProgramCacheKey());
  });
});

describe('the canyon cell', () => {
  test('a lit recess reads the canyon from a one-texel map: every maze cell is on its grid, of a zone (not the Yard), with no walls', () => {
    for (const look of ['plain', 'shade', 'stone'] as const) {
      const u = compiled(lit(look)).uniforms;
      const tex = u.tLayout.value as THREE.DataTexture;
      expect(tex.image.width, look).toBe(1);
      expect(tex.image.height, look).toBe(1);
      const [red, zone] = tex.image.data as Uint8Array;
      expect(red, look).toBe(0);
      expect(zone, look).toBeGreaterThanOrEqual(1); // the Yard is zone 0: open sky, no mist
      expect(zone, look).toBeLessThanOrEqual(SECTORS.length);
      expect(u.uLayoutN.value, look).toBe(N);
      expect(tex.magFilter, look).toBe(THREE.NearestFilter);
      expect(tex.generateMipmaps, look).toBe(false);
    }
    // One map for the session, shared by every recess.
    expect(compiled(lit('plain')).uniforms.tLayout).toBe(compiled(lit('stone')).uniforms.tLayout);
  });
});

describe('the geometry', () => {
  const shape = (): THREE.ShapeGeometry => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.65, 0); sh.lineTo(0.65, 0); sh.lineTo(0.65, 1.65); sh.absarc(0, 1.65, 0.65, 0, Math.PI, false); sh.lineTo(-0.65, 0);
    return new THREE.ShapeGeometry(sh, 8);
  };

  test('hideRecessGeometry gives every vertex an aPart of 0 (as a piece\'s), in place, and keeps the UVs and the rest', () => {
    const g = shape(), uv = Array.from(g.getAttribute('uv').array), pos = Array.from(g.getAttribute('position').array);
    expect(hideRecessGeometry(g)).toBe(g);
    const a = g.getAttribute('aPart');
    expect(a.itemSize).toBe(1);
    expect(a.count).toBe(g.getAttribute('position').count);
    expect(Array.from(a.array).every((v) => v === 0)).toBe(true);
    expect(Array.from(g.getAttribute('uv').array)).toEqual(uv);
    expect(Array.from(g.getAttribute('position').array)).toEqual(pos);
    expect(Object.keys(g.attributes).sort()).toEqual(['aPart', 'normal', 'position', 'uv']);
  });

  test('twice adds it once: the same attribute is kept', () => {
    const g = hideRecessGeometry(shape()), a = g.getAttribute('aPart');
    expect(hideRecessGeometry(g).getAttribute('aPart')).toBe(a);
  });
});

describe('the shade look', () => {
  /** shade's fragment with its two lines taken out: the uniform and the multiply. */
  const unshaded = (f: string): string => f.replace('\nuniform float uRecessShade;', '').replace(/gl_FragColor\.rgb \*= uRecessShade;[^\n]*\n/, '');

  test('shade is the walls\' riding stone, word for word but for its shade: the lock slabs\' vertex shader, their fragment with two lines more', () => {
    const r = compiled(lit('shade')), l = compiled(LOCK);
    expect(r.vertexShader).toBe(l.vertexShader); // its own UVs, in relief, aPart read (hideRecessGeometry's 0)
    expect(r.fragmentShader).not.toBe(l.fragmentShader);
    expect(unshaded(r.fragmentShader)).toBe(l.fragmentShader);
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap'] as const) expect(lit('shade')[k], k).toBe(LOCK[k]);
    expect(Object.keys(r.uniforms).sort()).toEqual([...Object.keys(l.uniforms), 'uRecessShade'].sort());
  });

  test('shade shades all its light, not its colour: the walls\' grey at their gain, the zones\' mean moss', () => {
    const m = lit('shade'), s = compiled(m);
    for (const ch of [m.color.r, m.color.g, m.color.b]) expect(ch).toBeCloseTo(STONE_GAIN, 6);
    expect(s.uniforms.uRecessShade.value).toBe(RECESS_SHADE);
    expect(s.uniforms.uMossZone).not.toBe(CANYON.uMossZone);
    expect(s.uniforms.uMossZone).toBe(compiled(lit('stone')).uniforms.uMossZone);
  });

  test('the shade multiplies the frame\'s light after the canyon\'s mist and before the tone mapping and the scene\'s fog', () => {
    const f = compiled(lit('shade')).fragmentShader;
    expect(f.match(/uniform float uRecessShade;/g)).toHaveLength(1);
    expect(f.match(/\*= uRecessShade;/g)).toHaveLength(1);
    const at = f.indexOf('gl_FragColor.rgb *= uRecessShade;');
    expect(at).toBeGreaterThan(f.indexOf('#include <opaque_fragment>')); // diffuse and specular alike
    expect(at).toBeGreaterThan(f.indexOf('mix( gl_FragColor.rgb, uMistColor * uDim')); // the mist in front of it too
    expect(at).toBeLessThan(f.indexOf('#include <tonemapping_fragment>')); // in linear light
    expect(f.indexOf('#include <tonemapping_fragment>')).toBeLessThan(f.indexOf('#include <fog_fragment>'));
    expect(f).not.toContain('outgoingLight *= uRecessShade;'); // not plain's place
  });

  test('shade is one program of its own: the riding stone\'s key and SHADE_KEY, the same at every texture quality', () => {
    const riding = `mz:${JSON.stringify(wallStoneOpts(S, true))}`;
    expect(lit('shade').customProgramCacheKey()).toBe(`${riding}${SHADE_KEY}`);
    expect(lit('shade', new Surfaces('low', null)).customProgramCacheKey()).toBe(lit('shade').customProgramCacheKey());
    const maze = [M.wall, M.riding, M.floor, M.rock, M.stones, M.tuft, M.plant, M.leaf, LOCK].map((m) => m.customProgramCacheKey());
    expect(maze).not.toContain(lit('shade').customProgramCacheKey());
    const keys = (['plain', 'shade', 'stone'] as const).map((look) => lit(look).customProgramCacheKey());
    expect(new Set(keys).size).toBe(3);
    expect(SHADE_KEY).not.toBe(RECESS_KEY);
  });

  test('a recess in shade is built at the build: the main warm draws its kind (aPart in its layout), and it casts no shadow', () => {
    const geo = hideRecessGeometry(new THREE.PlaneGeometry(1.3, 2.3));
    const c = chunkedInstances(geo, lit('shade'), 2, (i, o) => { o.position.set(i * 60, 0, 0); }, { name: 'hideRecess', receiveShadow: true });
    const scene = new THREE.Scene();
    scene.add(...c.meshes);
    const renderer = { shadowMap: { enabled: true } } as THREE.WebGLRenderer; // all kinds reads of it: the shadow map's switch (lightsState)
    const kinds = new MainWarm().kinds(renderer, scene, new THREE.PerspectiveCamera(), null); // the canvas: the direct route's warm
    for (const mesh of c.meshes) {
      expect(kinds).toContain(mainKind(mesh));
      expect(mainKind(mesh)).toContain('aPart:1:Float32Array');
      expect(mesh.instanceColor).toBeNull();
      expect(mesh.castShadow).toBe(false); // no shadow program: the shadow warm has nothing of it
      expect(mesh.receiveShadow).toBe(true);
    }
  });
});
