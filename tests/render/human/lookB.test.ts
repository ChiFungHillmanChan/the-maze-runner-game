import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Palette } from '../../../src/people/bodies';
import { FEATURE_COLOUR } from '../../../src/render/characters';
import { ATTIRE_LAYERS } from '../../../src/render/gfx/paint/peopleSets';
import {
  EYE_WHITE, FACE_UV, HUMAN_DEPTH_PROGRAM, HUMAN_GLINT, HUMAN_PROGRAM, HUMAN_ROLE_LAYERS, IRIS_DEGREES, dressHuman, humanDepthMaterial,
  humanSkinColour, setHumanLow, type HumanLook,
} from '../../../src/render/human/lookB';
import { HUMAN_ROLES, makeHuman, prepareHuman, type HumanRole, type HumanTemplate } from '../../../src/render/human/prepare';
import { layeredStub } from '../figure/layeredStub';
import { BRAM, parseGlb } from './helpers';

// Look B on a MakeHuman body (Task 6): one MeshPhysicalMaterial per person, one program for all, the mockup's variant B
// painted in the shader by each vertex's role part and its UVs; blink, jaw and gaze moved in bind space before skinning.

interface Shader { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }
/** A copy of three's `lib` shaders, as the renderer hands them to onBeforeCompile. */
const lib = (name: 'physical' | 'depth'): Shader => ({
  vertexShader: THREE.ShaderLib[name].vertexShader,
  fragmentShader: THREE.ShaderLib[name].fragmentShader,
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib[name].uniforms),
});
/** `m`'s onBeforeCompile run on a copy of three's physical (or depth) shaders. */
function compiled(m: THREE.Material, name: 'physical' | 'depth' = 'physical'): Shader {
  const s = lib(name);
  m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return s;
}

const PALETTE: Palette = { skin: 0xa87650, hair: 0x8e4a22, shirt: 0x4e6070, trousers: 0x36404a, accent: 0x30302a };
const LOOK: HumanLook = { age: 0.654, stubble: 0.7, ageLines: 0.45, dirt: 0.5, undertone: 0.6 };
const EYES = HUMAN_ROLES.indexOf('eyes'), FEATURES = HUMAN_ROLES.indexOf('features');
const DELTA_LINE = 'transformed += blinkDelta * uBlink + jawDelta * uJaw;';

let template: HumanTemplate;
beforeAll(async () => {
  template = prepareHuman((await parseGlb(BRAM)).scene);
});

/** A new person from the template, dressed: its meshes and its uniforms. */
function dressed(look: HumanLook = LOOK, p: Palette = PALETTE) {
  const h = makeHuman(template);
  const u = dressHuman(h.person, p, look, layeredStub());
  return { ...h, u, material: h.lods[0].material as THREE.MeshPhysicalMaterial };
}

/** Where the `{ ... }` block opening at the first `{` at or after `from` ends (its closing brace), braces matched. */
function blockEnd(src: string, from: number): number {
  let depth = 0;
  for (let i = src.indexOf('{', from); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return i;
  }
  throw new Error('unmatched brace');
}
/** Every [start, end] of a block headed `header` in `src`. */
function blocks(src: string, header: string): [number, number][] {
  const out: [number, number][] = [];
  for (let at = src.indexOf(header); at >= 0; at = src.indexOf(header, at + 1)) out.push([at, blockEnd(src, at)]);
  return out;
}
const indexesOf = (src: string, text: string): number[] => {
  const out: number[] = [];
  for (let at = src.indexOf(text); at >= 0; at = src.indexOf(text, at + 1)) out.push(at);
  return out;
};
const inside = (at: number, spans: [number, number][]): boolean => spans.some(([a, b]) => at > a && at < b);

describe('the material', () => {
  test('every person shares one program: one key, one text, its own uniforms', () => {
    expect(HUMAN_PROGRAM).toBe('humanBodyB');
    const a = dressed(), b = dressed({ age: 0.2, stubble: 0, ageLines: 0, dirt: 0, undertone: 0 }, { ...PALETTE, skin: 0x6b4128 });
    expect(a.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(a.material).not.toBe(b.material);
    expect(a.material.customProgramCacheKey()).toBe(HUMAN_PROGRAM);
    expect(b.material.customProgramCacheKey()).toBe(HUMAN_PROGRAM);
    const sa = compiled(a.material), sb = compiled(b.material);
    expect(sa.vertexShader).toBe(sb.vertexShader);
    expect(sa.fragmentShader).toBe(sb.fragmentShader);
    expect(a.material.defines).toEqual(b.material.defines);
    expect(sa.uniforms.uRole.value).not.toBe(sb.uniforms.uRole.value);
    // Both LODs wear it, and one depth material, the same for both.
    for (const mesh of a.lods) {
      expect(mesh.material).toBe(a.material);
      expect(mesh.customDepthMaterial).toBe(a.lods[0].customDepthMaterial);
    }
    expect(a.lods[0].customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(a.lods[0].customDepthMaterial!.customProgramCacheKey()).toBe(HUMAN_DEPTH_PROGRAM);
    // The template's own placeholder is left alone.
    expect((template.lods[0].material as THREE.Material).name).toBe('human');
  });

  test('dressHuman\'s uniforms are the ones the shader reads', () => {
    const { u, material } = dressed();
    const s = compiled(material);
    expect(s.uniforms.uBlink).toBe(u.blink);
    expect(s.uniforms.uJaw).toBe(u.jaw);
    expect(s.uniforms.uGaze).toBe(u.gaze);
    expect(u.gaze.value).toBeInstanceOf(THREE.Vector2);
    u.blink.value = 0.7;
    u.jaw.value = 0.3;
    u.gaze.value.set(0.2, -0.1);
    expect(s.uniforms.uBlink.value).toBe(0.7);
    expect(s.uniforms.uJaw.value).toBe(0.3);
    expect(s.uniforms.uGaze.value.toArray()).toEqual([0.2, -0.1]);
    // A second compile (a context loss, a new renderer) reads the same holders.
    expect(compiled(material).uniforms.uBlink).toBe(u.blink);
    // The glints' brightness is one holder for everyone, the mockup's day value to start.
    expect(s.uniforms.uGlint).toBe(HUMAN_GLINT);
    expect(HUMAN_GLINT.value).toBe(2.2);
  });

  test('the colours come from the palette by role: features FEATURE_COLOUR, the eyes white, the skin with its undertone', () => {
    const { material } = dressed();
    const role = compiled(material).uniforms.uRole.value as Float32Array;
    expect(role).toBeInstanceOf(Float32Array);
    expect(role.length).toBe(3 * 8);
    const at = (r: (typeof HUMAN_ROLES)[number]): number[] => Array.from(role.subarray(3 * HUMAN_ROLES.indexOf(r), 3 * HUMAN_ROLES.indexOf(r) + 3));
    const linear = (hex: number): number[] => new THREE.Color(hex).toArray();
    for (const r of ['hair', 'shirt', 'trousers', 'accent'] as const) {
      at(r).forEach((x, i) => expect(x, r).toBeCloseTo(linear(PALETTE[r])[i], 6));
    }
    at('features').forEach((x, i) => expect(x).toBeCloseTo(linear(FEATURE_COLOUR)[i], 6));
    at('eyes').forEach((x, i) => expect(x).toBeCloseTo(linear(EYE_WHITE)[i], 6));
    at('skin').forEach((x, i) => expect(x).toBeCloseTo(humanSkinColour(PALETTE.skin, LOOK.undertone).toArray()[i], 6));
    // The undertone: 0 the olive end (green up, blue down), 1 the ruddy end (red up).
    const olive = humanSkinColour(PALETTE.skin, 0), ruddy = humanSkinColour(PALETTE.skin, 1), base = new THREE.Color(PALETTE.skin);
    expect(olive.g / base.g).toBeGreaterThan(1);
    expect(ruddy.r / base.r).toBeGreaterThan(1.04);
    expect(ruddy.g / base.g).toBeLessThan(1);
  });

  test('the look\'s numbers reach the shader: stubble, age lines, dirt', () => {
    const { material } = dressed();
    const s = compiled(material);
    expect(s.uniforms.uStubble.value).toBe(LOOK.stubble);
    expect(s.uniforms.uAgeLines.value).toBe(LOOK.ageLines);
    expect(s.uniforms.uDirt.value).toBe(LOOK.dirt);
    expect(s.uniforms.uBlush.value).toBeGreaterThan(0.5);
    expect(s.uniforms.uBlush.value).toBeLessThan(0.86);
    // A clean young face: no stubble, no lines, no dirt.
    const young = compiled(dressed({ age: 0.3, stubble: 0, ageLines: 0, dirt: 0, undertone: 0.5 }).material);
    expect(young.uniforms.uStubble.value).toBe(0);
    expect(young.uniforms.uBlush.value).toBe(0.85);
  });

  test('each part\'s cloth tile is its own metres a UV, over the attire\'s tile', () => {
    const { material } = dressed();
    const tile = compiled(material).uniforms.uTile.value as Float32Array;
    expect(tile.length).toBe(8);
    // Bram's shirt spans about 1.8 m a UV, his hair 0.86: 7 and 3.4 tiles of 0.25 m.
    expect(tile[HUMAN_ROLES.indexOf('shirt')]).toBeGreaterThan(6.4);
    expect(tile[HUMAN_ROLES.indexOf('shirt')]).toBeLessThan(8);
    expect(tile[HUMAN_ROLES.indexOf('hair')]).toBeGreaterThan(3);
    expect(tile[HUMAN_ROLES.indexOf('hair')]).toBeLessThan(3.9);
  });
});

describe('the vertex stage', () => {
  test('blink and jaw move in bind space: the delta line is after begin_vertex, before skinning_vertex', () => {
    const v = compiled(dressed().material).vertexShader;
    expect(indexesOf(v, DELTA_LINE)).toHaveLength(1);
    const at = v.indexOf(DELTA_LINE);
    expect(at).toBeGreaterThan(v.indexOf('#include <begin_vertex>'));
    expect(at).toBeLessThan(v.indexOf('#include <skinning_vertex>'));
    expect(v.indexOf('#include <skinning_vertex>')).toBeGreaterThan(0);
    for (const a of ['attribute vec3 blinkDelta;', 'attribute vec3 jawDelta;', 'attribute vec3 eyeCentre;', 'attribute float part;', 'uniform float uBlink;', 'uniform float uJaw;', 'uniform vec2 uGaze;']) {
      expect(v, a).toContain(a);
    }
  });

  test('the gaze turns the eyes alone, about their centres, clamped, and their normals with them', () => {
    const v = compiled(dressed().material).vertexShader;
    const eyes = blocks(v, `if ( humanPart == ${EYES} )`);
    expect(eyes.length).toBe(2); // the normal (at beginnormal) and the position (after the deltas)
    const turns = indexesOf(v, 'humanGazeMatrix( uGaze )');
    expect(turns).toHaveLength(2);
    for (const at of turns) expect(inside(at, eyes), 'every turn inside an eyes branch').toBe(true);
    expect(v).toContain('transformed = eyeCentre + humanGazeMatrix( uGaze ) * ( transformed - eyeCentre );');
    expect(v).toContain('objectNormal = humanGazeMatrix( uGaze ) * objectNormal;');
    expect(v.indexOf('objectNormal = humanGazeMatrix')).toBeGreaterThan(v.indexOf('#include <beginnormal_vertex>'));
    expect(v.indexOf('objectNormal = humanGazeMatrix')).toBeLessThan(v.indexOf('#include <skinnormal_vertex>'));
    expect(v.indexOf('transformed = eyeCentre')).toBeGreaterThan(v.indexOf(DELTA_LINE));
    expect(v.indexOf('transformed = eyeCentre')).toBeLessThan(v.indexOf('#include <skinning_vertex>'));
    expect(v).toContain('clamp( gaze.x, -0.35, 0.35 )');
    expect(v).toContain('clamp( gaze.y, -0.25, 0.25 )');
    // The part is the rounded byte: Uint8 reaches the shader as a float.
    expect(v).toContain('int humanPart = clamp( int( part + 0.5 ), 0, 7 );');
  });

  test('the iris is painted from the bind-pose direction off the eye\'s centre, so it turns with the eye', () => {
    const v = compiled(dressed().material).vertexShader;
    expect(v).toContain('vEyeDir = position - eyeCentre;');
    expect(v.indexOf('vEyeDir = position - eyeCentre;')).toBeLessThan(v.indexOf('#include <skinning_vertex>'));
  });
});

describe('the fragment stage', () => {
  test('each role part reads the attire layer of its name, and the part branches follow HUMAN_ROLES', () => {
    // By name (peopleSets' ATTIRE_LAYERS): skin and hair their own layers, the three cloths the weave, twill and leather.
    expect(HUMAN_ROLE_LAYERS).toEqual({ skin: 'skin', hair: 'hair', shirt: 'weave', trousers: 'twill', accent: 'leather' });
    const layered = Object.keys(HUMAN_ROLE_LAYERS);
    // The shader reads layer min(part, layered - 1): the layered roles come first in HUMAN_ROLES, in ATTIRE_LAYERS's
    // order, so each one's part index is its layer's.
    expect(HUMAN_ROLES.slice(0, layered.length)).toEqual(layered);
    expect(ATTIRE_LAYERS).toHaveLength(layered.length);
    for (const [role, layer] of Object.entries(HUMAN_ROLE_LAYERS)) {
      expect(ATTIRE_LAYERS[HUMAN_ROLES.indexOf(role as HumanRole)], role).toBe(layer);
    }
    // Each branch on the part is its role's index: skin, hair (and its strands' turned UVs), the cloths after hair up to
    // accent, the features and the eyes.
    const part = (r: HumanRole): number => HUMAN_ROLES.indexOf(r);
    const f = compiled(dressed().material).fragmentShader;
    expect(f).toContain(`float( min( humanPart, ${layered.length - 1} ) )`);
    expect(f).toContain(`( humanPart == ${part('hair')} ? vUv.yx : vUv )`);
    expect(f).toContain(`if ( humanPart == ${part('skin')} ) {`);
    expect(f).toContain(`} else if ( humanPart == ${part('hair')} ) {`);
    expect(f).toContain(`} else if ( humanPart <= ${part('accent')} ) {`);
    expect(f).toContain(`} else if ( humanPart == ${part('features')} ) {`);
    expect(f).toContain(`} else if ( humanPart == ${part('eyes')} ) {`);
  });

  test('discard is only inside the features branch', () => {
    const f = compiled(dressed().material).fragmentShader;
    const features = blocks(f, `if ( humanPart == ${FEATURES} )`);
    expect(features).toHaveLength(1);
    const discards = indexesOf(f, 'discard');
    expect(discards.length).toBeGreaterThan(0);
    for (const at of discards) expect(inside(at, features), `discard at ${at}`).toBe(true);
  });

  test('the brows and the upper lash lines are cut out; the lower lash lines go', () => {
    const f = compiled(dressed().material).fragmentShader;
    const [features] = blocks(f, `if ( humanPart == ${FEATURES} )`);
    const body = f.slice(features[0], features[1]);
    expect(body).toContain('humanCard == 1'); // brow
    expect(body).toContain('humanCard == 2'); // upper lash line
    expect(body).toContain('vLash');
  });

  test('the eyes: a white, an iris of the recipe\'s angle with a pupil, and a glint lit by uGlint', () => {
    const f = compiled(dressed().material).fragmentShader;
    expect(IRIS_DEGREES).toBe(30);
    const [eyes] = blocks(f, `if ( humanPart == ${EYES} )`);
    const body = f.slice(eyes[0], eyes[1]);
    expect(body).toContain('normalize( vEyeDir )');
    expect(body).toContain(String(Math.sin((IRIS_DEGREES * Math.PI) / 180).toFixed(6)));
    expect(f).toContain('totalEmissiveRadiance += uGlint * humanGlint;');
    expect(f.indexOf('totalEmissiveRadiance += uGlint')).toBeGreaterThan(f.indexOf('#include <emissivemap_fragment>'));
  });

  test('skin wraps the light past the terminator, reddened: three\'s diffuse line, mixed by the skin\'s weight', () => {
    const f = compiled(dressed().material).fragmentShader;
    expect(f).not.toContain('#include <lights_physical_pars_fragment>');
    expect(f).toContain('reflectedLight.directDiffuse += mix( irradiance, humanWrapped, humanSkinW ) * diffuseBRDF * ( 1.0 - F );');
    expect(f).toContain('float humanSkinW = 0.0;');
  });

  test('the derivatives are taken outside every branch', () => {
    const f = compiled(dressed().material).fragmentShader;
    const branches = [...blocks(f, 'if ( humanPart =='), ...blocks(f, 'else if ( humanPart')];
    for (const fn of ['dFdx(', 'dFdy(', 'fwidth(']) {
      for (const at of indexesOf(f, fn)) {
        // three's own chunks take theirs at the top level; ours too, in the bump and the frame
        expect(inside(at, branches), `${fn} at ${at}: ${f.slice(at - 60, at + 30)}`).toBe(false);
      }
    }
  });

  test('Low skips the fold normal and the hair\'s anisotropy, on one define', () => {
    const { material } = dressed();
    expect(material.anisotropy).toBeGreaterThan(0);
    expect(material.defines?.HUMAN_LOW).toBeUndefined();
    const version = material.version;
    setHumanLow(material, true);
    expect(material.defines?.HUMAN_LOW).toBe('');
    expect(material.anisotropy).toBe(0);
    expect(material.version).toBeGreaterThan(version);
    expect(material.customProgramCacheKey()).toBe(HUMAN_PROGRAM);
    const f = compiled(material).fragmentShader;
    expect(f).toContain('#ifndef HUMAN_LOW');
    setHumanLow(material, false);
    expect(material.defines?.HUMAN_LOW).toBeUndefined();
    expect(material.anisotropy).toBe(0.6);
  });
});

describe('the depth material', () => {
  test('shadows see the same deltas and gaze, on the same holders; the features cast nothing', () => {
    const { u, material, lods } = dressed();
    const d = humanDepthMaterial(material);
    expect(d).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(d.customProgramCacheKey()).toBe(HUMAN_DEPTH_PROGRAM);
    const s = compiled(d, 'depth');
    expect(indexesOf(s.vertexShader, DELTA_LINE)).toHaveLength(1);
    expect(s.vertexShader.indexOf(DELTA_LINE)).toBeLessThan(s.vertexShader.indexOf('#include <skinning_vertex>'));
    expect(s.vertexShader).toContain('transformed = eyeCentre + humanGazeMatrix( uGaze ) * ( transformed - eyeCentre );');
    expect(s.uniforms.uBlink).toBe(u.blink);
    expect(s.uniforms.uJaw).toBe(u.jaw);
    expect(s.uniforms.uGaze).toBe(u.gaze);
    const fold = s.vertexShader.indexOf(`if ( humanPart == ${FEATURES} ) transformed = vec3( 0.0 );`);
    expect(fold).toBeGreaterThan(s.vertexShader.indexOf('#include <skinning_vertex>'));
    // The one dressHuman hung on the meshes reads them too.
    expect(compiled(lods[0].customDepthMaterial!, 'depth').uniforms.uBlink).toBe(u.blink);
    expect(() => humanDepthMaterial(new THREE.MeshPhysicalMaterial())).toThrow();
  });
});

// ---- The face's regions, in the head's UVs (MakeHuman's layout, so every body's), pinned to Bram ----------------------

describe('the face regions', () => {
  const SKIN = HUMAN_ROLES.indexOf('skin');
  let g: THREE.BufferGeometry;
  let p: THREE.BufferAttribute, uv: THREE.BufferAttribute, part: THREE.BufferAttribute, normal: THREE.BufferAttribute;
  beforeAll(() => {
    g = template.lods[0].geometry;
    p = g.getAttribute('position') as THREE.BufferAttribute;
    uv = g.getAttribute('uv') as THREE.BufferAttribute;
    part = g.getAttribute('part') as THREE.BufferAttribute;
    normal = g.getAttribute('normal') as THREE.BufferAttribute;
  });
  const skin = (): number[] => [...Array(p.count).keys()].filter((v) => part.getX(v) === SKIN);
  const inIsland = (v: number): boolean => uv.getX(v) > FACE_UV.island.u0 && Math.abs(uv.getY(v) - FACE_UV.island.mid) < FACE_UV.island.half;
  /**
   * Where (across, down) in the face's UV frame lies on Bram's +x half: the place in the head island's triangle that
   * holds it in UV, its corners' positions mixed by its barycentric weights; in a hole of the island (the mouth's slit,
   * an eye's opening), its nearest vertex.
   */
  function at(ax: number, u: number): THREE.Vector3 {
    const index = g.index!, want = new THREE.Vector2(u, FACE_UV.island.mid - ax);
    const t = new THREE.Triangle(), w = new THREE.Vector3(), out = new THREE.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      const c = [0, 1, 2].map((k) => index.getX(i + k));
      if (c.some((v) => part.getX(v) !== SKIN || !inIsland(v) || p.getX(v) < -1e-4)) continue;
      t.set(...(c.map((v) => new THREE.Vector3(uv.getX(v), uv.getY(v), 0)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]));
      if (!t.containsPoint(w.set(want.x, want.y, 0))) continue;
      t.getBarycoord(w.set(want.x, want.y, 0), w);
      return out.set(0, 0, 0)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(p, c[0]), w.x)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(p, c[1]), w.y)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(p, c[2]), w.z);
    }
    let best = -1, bd = Infinity;
    for (const v of skin()) {
      if (!inIsland(v) || p.getX(v) < -1e-4) continue;
      const d = Math.hypot(FACE_UV.island.mid - uv.getY(v) - ax, uv.getX(v) - u);
      if (d < bd) { bd = d; best = v; }
    }
    return out.fromBufferAttribute(p, best);
  }
  const near = (name: string, got: THREE.Vector3, x: number, y: number, mm = 4): void => {
    expect(Math.hypot(got.x - x, got.y - y) * 1000, `${name}: ${got.x.toFixed(4)} ${got.y.toFixed(4)}`).toBeLessThan(mm);
  };

  test('the head island is the face, chin to hairline, and holds all of it', () => {
    const island = skin().filter(inIsland);
    expect(island.length).toBeGreaterThan(1000);
    for (const v of island) {
      expect(p.getY(v)).toBeGreaterThan(1.52);
      expect(p.getY(v)).toBeLessThan(1.72);
      expect(Math.abs(p.getX(v))).toBeLessThan(0.1);
    }
    // Every forward-facing skin vertex of the face (bar the lids, the lips' inside and the nostrils) is on it.
    let face = 0;
    for (const v of skin()) {
      if (Math.abs(p.getX(v)) > 0.05 || p.getY(v) < 1.55 || p.getY(v) > 1.7 || normal.getZ(v) < 0.6 || p.getZ(v) < 0.1) continue;
      const lid = FACE_UV.lids.some((l) => uv.getX(v) >= l.u0 && uv.getX(v) <= l.u1 && uv.getY(v) >= l.v0 && uv.getY(v) <= l.v1);
      if (lid) continue;
      face++;
      expect(inIsland(v), `face vertex ${v} at ${p.getX(v).toFixed(3)} ${p.getY(v).toFixed(3)}`).toBe(true);
    }
    expect(face).toBeGreaterThan(300);
  });

  test('each region sits on its feature', () => {
    const F = FACE_UV;
    near('the eye socket', at(F.socket[0], F.socket[1]), 0.031, 1.6636);
    near('the blush', at(F.blush[0], F.blush[1]), 0.033, 1.6169);
    near('the cheek\'s hollow', at(F.hollow[0], F.hollow[1]), 0.0448, 1.5977);
    near('the lips', at(F.lips[0], F.lips[1]), 0, 1.5855);
    near('the mouth\'s corner (the lips\' reach)', at(F.lips[2] * 0.82, F.lips[1]), 0.0255, 1.585, 5);
    near('the lower face\'s shade, top', at(0, F.lower[0]), 0, 1.5761);
    near('the lower face\'s shade, bottom', at(0, F.lower[1]), 0, 1.5426);
    near('the stubble\'s top, under the nose', at(0, F.stubble.top[0]), 0, 1.6073, 5);
    near('the stubble\'s top, at the cheek', at(F.stubble.knee[1], F.stubble.top[1]), 0.0607, 1.636, 5);
    near('the stubble\'s end, under the chin', at(0, F.stubble.chin[1]), 0, 1.533);
    near('the laugh line\'s top, by the nose', at(F.nasolabial.ax[0], F.nasolabial.u[0]), 0.0255, 1.6169);
    near('the laugh line\'s foot, by the mouth', at(F.nasolabial.ax[0] + F.nasolabial.ax[1], F.nasolabial.u[1]), 0.0435, 1.5761);
    near('the frown line, between the brows', at(F.frown.ax, F.frown.u0), 0.0037, 1.6635);
    near('the forehead\'s first line', at(0, F.forehead.u[0]), 0, 1.6838);
    near('the forehead\'s second line', at(0, F.forehead.u[1]), 0, 1.6914);
    near('the crow\'s feet', at(F.crowsFeet.ax0, F.crowsFeet.u0), 0.046, 1.662, 5);
    near('the T-zone, on the nose\'s bridge', at(F.tzone[0], F.tzone[1]), 0, 1.66);
  });

  test('the lid islands are the lids, and their frame maps a lid onto the head\'s', () => {
    for (const [side, l] of [[-1, FACE_UV.lids[0]], [1, FACE_UV.lids[1]]] as const) {
      const lid = skin().filter((v) => uv.getX(v) >= l.u0 && uv.getX(v) <= l.u1 && uv.getY(v) >= l.v0 && uv.getY(v) <= l.v1);
      expect(lid.length).toBeGreaterThan(100);
      for (const v of lid) {
        expect(Math.sign(p.getX(v))).toBe(side);
        expect(Math.abs(p.getX(v))).toBeGreaterThan(0.012);
        expect(Math.abs(p.getX(v))).toBeLessThan(0.05);
        expect(p.getY(v)).toBeGreaterThan(1.64);
        expect(p.getY(v)).toBeLessThan(1.68);
      }
      // A lid vertex facing out, put in the head's frame, lands on the head island where the lid lies.
      let checked = 0;
      for (const v of lid) {
        if (normal.getZ(v) < 0.3) continue;
        const ax = l.ax[0] * uv.getX(v) + l.ax[1] * uv.getY(v) + l.ax[2], u = l.u[0] * uv.getX(v) + l.u[1] * uv.getY(v) + l.u[2];
        near(`lid vertex ${v}`, at(ax, u), Math.abs(p.getX(v)), p.getY(v), 6);
        checked++;
      }
      expect(checked).toBeGreaterThan(50);
    }
  });

  test('the mouth\'s box, off the hands, is the inside of the mouth', () => {
    const m = FACE_UV.mouth;
    const mouth = skin().filter((v) => uv.getX(v) >= m.u0 && uv.getX(v) <= m.u1 && uv.getY(v) >= m.v0 && uv.getY(v) <= m.v1 && Math.abs(p.getX(v)) < m.rest);
    expect(mouth.length).toBeGreaterThan(100);
    for (const v of mouth) {
      expect(Math.abs(p.getX(v))).toBeLessThan(0.05);
      expect(p.getY(v)).toBeGreaterThan(1.54);
      expect(p.getY(v)).toBeLessThan(1.64);
      expect(p.getZ(v)).toBeLessThan(0.16); // behind the lips' front
    }
  });
});
