import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { LOOK_DEVICE } from '../../../src/dev/look';
import { FOG_FIRST_TONEMAPPING, FOG_TAIL, STOCK_TONEMAPPING } from '../../../src/render/gfx/fogFirst';
import { presetValues } from '../../../src/render/gfx/settings';
import { Surfaces, sessionSurfaces } from '../../../src/render/gfx/surfaces';
import { CORE_AT, CORE_COLOR, CORE_R } from '../../../src/render/husk/pure/frame';
import { CORE_GONE, CORE_I, CRACK, HALO, coreFade, fogLeft, glowPeak, haloA, holeAt, holeStretch, rootGlow, stoneGlow } from '../../../src/render/husk/pure/glow';
import { PART } from '../../../src/render/husk/pure/joints';
import {
  CORE_FADE, HALO_FOG, HUSK_ATTRS, HUSK_JOINTS, HUSK_KEYS, HUSK_LOOK, glf, huskHears, huskMaterials, type HuskMaterials,
} from '../../../src/render/husk/materials';
import { fixtureLayout } from '../../../src/render/maze/pure/layout';
import { CANYON, layoutTexture, mazeMaterials } from '../../../src/render/maze/stone';
import { HIGH, LOW } from '../drawCost';

// Each patch is run on three's own standard and depth shaders: m.onBeforeCompile({ vertexShader, fragmentShader, uniforms: {} }).
// The core and the halo are ShaderMaterials: their own text and uniforms are what three compiles.

const MEDIUM = presetValues('medium', LOOK_DEVICE);

interface Shader { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }

const libOf = (m: THREE.Material) => (m instanceof THREE.MeshDepthMaterial ? THREE.ShaderLib.depth : THREE.ShaderLib.standard);
const fresh = (m: THREE.Material): Shader => ({ uniforms: {}, vertexShader: libOf(m).vertexShader, fragmentShader: libOf(m).fragmentShader });

function patched(m: THREE.Material, s: Shader = fresh(m)): Shader {
  if (m instanceof THREE.ShaderMaterial) return { uniforms: m.uniforms, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader };
  m.onBeforeCompile(s as never, null as never);
  return s;
}

const five = (m: HuskMaterials): THREE.Material[] => [m.stone, m.root, m.core, m.halo, m.depth];

/** What decides each material's program and how it draws: its key, defines, version, shader text and textures. */
const programsOf = (m: HuskMaterials) => five(m).map((x) => {
  const s = patched(x), t = x as unknown as Record<string, THREE.Texture | null | undefined>;
  return {
    key: x.customProgramCacheKey(), defines: JSON.stringify((x as { defines?: object }).defines ?? null), version: x.version,
    vs: s.vertexShader, fs: s.fragmentShader, maps: ['map', 'normalMap', 'roughnessMap', 'aoMap'].map((k) => t[k]?.uuid ?? null),
    visible: x.visible, transparent: x.transparent, blending: x.blending, depthWrite: x.depthWrite,
  };
});

/** A shader's text with every #include put in, as three does at compile. */
const resolve = (src: string): string =>
  src.replace(/#include <(\w+)>/g, (_, n: string) => resolve((THREE.ShaderChunk as unknown as Record<string, string>)[n] ?? ''));
const uncomment = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/** The names declared at the top of main() (nested blocks left out), in order. */
function mainNames(src: string): string[] {
  const code = uncomment(resolve(src)), at = code.indexOf('void main() {');
  expect(at).toBeGreaterThan(0);
  let depth = 0, top = '';
  for (let i = at + 'void main() {'.length; i < code.length; i++) {
    const ch = code[i];
    if (ch === '{') depth++;
    else if (ch === '}') { if (depth === 0) break; depth--; }
    else if (depth === 0) top += ch;
  }
  const out: string[] = [];
  for (const line of top.split(';')) {
    const d = /^\s*(?:#[^\n]*\n\s*)*(?:float|int|bool|[iu]?vec[234]|mat[234])\s+([A-Za-z_]\w*)/.exec(line);
    if (d) out.push(d[1]);
  }
  return out;
}

/**
 * The names a patch declares at the top of main(), in order: what `patched` declares there beyond `stock`. Each must be new
 * (three's own may repeat a name in two #if branches, which never both compile), and none declared twice: no redeclaration.
 */
function added(patchedSrc: string, stock: string): string[] {
  const theirs = mainNames(stock), out = mainNames(patchedSrc);
  for (const n of theirs) out.splice(out.indexOf(n), 1);
  for (const n of out) expect(theirs, n).not.toContain(n);
  expect(new Set(out).size, out.join(' ')).toBe(out.length);
  return out;
}

/** The text a patch put right after `#include <name>`, up to three's next include. */
function after(src: string, name: string): string {
  const needle = `#include <${name}>\n`, at = src.indexOf(needle);
  expect(at, name).toBeGreaterThanOrEqual(0);
  const rest = src.slice(at + needle.length), next = rest.search(/^\s*#include </m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** GLSL's smoothstep, for evaluating the halo's own text. */
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** HALO_FOG run as JS (fogDensity, z), with CORE_FADE's coreFade and GLSL's smoothstep in scope. */
function haloFogJs(): (d: number, z: number) => number {
  const js = (src: string): string => /\{([\s\S]*)\}/.exec(src)![1].replace(/\bfloat\s+/g, 'let ').replace(/\bexp\(/g, 'Math.exp(');
  const fade = new Function('x', 'smoothstep', js(CORE_FADE)) as (x: number, s: typeof smoothstep) => number;
  const fog = new Function('fogDensity', 'z', 'smoothstep', 'coreFade', js(HALO_FOG)) as (d: number, z: number, s: typeof smoothstep, c: (x: number) => number) => number;
  return (d, z) => fog(d, z, smoothstep, (x) => fade(x, smoothstep));
}

describe('the programs', () => {
  test('six programs, each keyed apart (the rag\'s since stage 4)', () => {
    const m = huskMaterials(), six = (): THREE.Material[] => [...five(m), m.rag], keys = six().map((x) => x.customProgramCacheKey());
    expect(keys).toEqual(Object.values(HUSK_KEYS));
    expect(new Set(keys).size).toBe(6);
    expect(HUSK_KEYS).toEqual({ stone: 'husk:stone', root: 'husk:root', core: 'husk:core', halo: 'husk:halo', depth: 'husk:depth', rag: 'husk:rag' });
    expect(six().map((x) => x.customProgramCacheKey())).toEqual(keys); // the same every time
  });

  test('look C\'s surfaces: the stone 0xcfc8be at normalScale 2.2, the root 0xe6dccf at 1.3, each on its own set, roughness map = ao map', () => {
    expect(HUSK_LOOK).toEqual({ stone: { tint: 0xcfc8be, rough: 1, nScale: 2.2 }, root: { tint: 0xe6dccf, rough: 1, nScale: 1.3 } });
    const s = new Surfaces('high', null), m = huskMaterials(s);
    for (const [mat, look, name] of [[m.stone, HUSK_LOOK.stone, 'huskstone'], [m.root, HUSK_LOOK.root, 'huskroot']] as const) {
      const set = s.set(name);
      expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(mat.color.getHex()).toBe(new THREE.Color(look.tint).getHex());
      expect(mat.normalScale.toArray()).toEqual([look.nScale, look.nScale]);
      expect(mat.roughness).toBe(1);
      expect(mat.metalness).toBe(0);
      expect(mat.map).toBe(set.map);
      expect(mat.normalMap).toBe(set.normalMap);
      expect(mat.roughnessMap).toBe(set.roughnessMap);
      expect(mat.aoMap).toBe(set.roughnessMap); // the set's third map: cavity in R, roughness in G
      expect(mat.normalMap).not.toBeNull(); // the stand-ins from the first frame: a texture never goes from none to some
    }
    expect(m.stone.map).not.toBe(m.root.map);
  });

  test('the session\'s materials: the same objects twice; another Surfaces has its own', () => {
    const a = huskMaterials(), b = huskMaterials(), c = huskMaterials(sessionSurfaces());
    expect(b).toBe(a);
    expect(c).toBe(a);
    for (const k of ['stone', 'root', 'core', 'halo', 'depth'] as const) expect(b[k]).toBe(a[k]);
    const s = new Surfaces('high', null), o = huskMaterials(s);
    expect(o).not.toBe(a);
    expect(o.stone).not.toBe(a.stone);
    expect(o.stone.map).toBe(s.set('huskstone').map);
    expect(huskMaterials(s)).toBe(o);
  });

  test('a patch whose chunk three no longer has throws, naming it', () => {
    const m = huskMaterials();
    for (const [mat, stage, inc] of [
      [m.stone, 'vertexShader', 'common'], [m.stone, 'vertexShader', 'beginnormal_vertex'], [m.stone, 'vertexShader', 'begin_vertex'],
      [m.root, 'fragmentShader', 'common'], [m.root, 'fragmentShader', 'emissivemap_fragment'], [m.stone, 'fragmentShader', 'lights_fragment_begin'],
      [m.stone, 'fragmentShader', 'tonemapping_fragment'], [m.depth, 'vertexShader', 'begin_vertex'], [m.depth, 'vertexShader', 'common'],
    ] as const) {
      const s = fresh(mat);
      s[stage] = s[stage].replace(`#include <${inc}>`, '');
      expect(() => mat.onBeforeCompile(s as never, null as never), `${mat.customProgramCacheKey()} ${inc}`).toThrow(new RegExp(inc));
    }
    // three's lights_fragment_begin itself without the line the terminator goes in front of.
    const chunks = THREE.ShaderChunk as unknown as Record<string, string>, was = chunks.lights_fragment_begin;
    chunks.lights_fragment_begin = was.replaceAll('RE_Direct( directLight,', 'RE_Direct(directLight,');
    try {
      expect(() => patched(m.stone)).toThrow(/lights_fragment_begin/);
    } finally {
      chunks.lights_fragment_begin = was;
    }
    for (const x of five(m)) expect(() => patched(x)).not.toThrow();
  });
});

describe('the rig: each vertex moves with its part, by the herd\'s joint texture (lane huskrig)', () => {
  const OLD = /\b(?:aRig|aLimb|aLean|rigTurn|rigPivot|uArm|uSway|uHead|uMove|uPulse|uTime)\b/;

  test('all five programs fetch their part\'s joint the same way: HUSK_JOINTS after common, uJoints a highp sampler2D, three texelFetch rows at part * 3 + k of the instance\'s row', () => {
    const m = huskMaterials();
    expect(HUSK_ATTRS).toEqual({ core: 'aCore' }); // the instance's own: the pulse. The pose rides the texture.
    expect(HUSK_JOINTS).toContain('uniform highp sampler2D uJoints;');
    const fetch = uncomment(HUSK_JOINTS).replace(/\s+/g, ' ');
    expect(fetch).toContain('void huskJoint( int part, out vec4 j0, out vec4 j1, out vec4 j2 ) {');
    expect(fetch).toContain('int x = part * 3;');
    for (const [k, j] of [['x', 'j0'], ['x + 1', 'j1'], ['x + 2', 'j2']]) expect(fetch).toContain(`${j} = texelFetch( uJoints, ivec2( ${k}, gl_InstanceID ), 0 );`);
    expect(fetch).toContain('vec3 huskTurn( vec4 j0, vec4 j1, vec4 j2, vec3 v ) { return vec3( dot( j0.xyz, v ), dot( j1.xyz, v ), dot( j2.xyz, v ) ); }');
    expect(fetch).toContain('vec3 huskMove( vec4 j0, vec4 j1, vec4 j2, vec3 p ) { return huskTurn( j0, j1, j2, p ) + vec3( j0.w, j1.w, j2.w ); }');
    expect(uncomment(HUSK_JOINTS)).not.toMatch(/\bmain\b|\btransformed\b|\bobjectNormal\b|\bv[A-Z]\w*\s*=/); // declarations only
    for (const x of [m.stone, m.root, m.depth]) {
      const vs = patched(x).vertexShader;
      expect(vs, x.customProgramCacheKey()).toContain(`#include <common>\nattribute float aPart;`);
      expect(vs.split(HUSK_JOINTS), x.customProgramCacheKey()).toHaveLength(2); // once
      expect(vs.indexOf(HUSK_JOINTS)).toBeGreaterThan(vs.indexOf('#include <common>'));
    }
    for (const x of [m.core, m.halo]) expect(x.vertexShader.split(HUSK_JOINTS), x.customProgramCacheKey()).toHaveLength(2);
    // The old rig is gone from every program: the arms' swing, the sway, the head, the creep's clock.
    for (const x of five(m)) {
      const s = patched(x);
      expect(s.vertexShader + s.fragmentShader, x.customProgramCacheKey()).not.toMatch(OLD);
    }
    expect(HUSK_JOINTS).not.toMatch(OLD);
  });

  test('the stone and the root: the normal turns with the part at beginnormal_vertex, the position moves with it at begin_vertex, both before three\'s instance matrix', () => {
    const m = huskMaterials();
    for (const x of [m.stone, m.root]) {
      const vs = patched(x).vertexShader, normal = after(vs, 'beginnormal_vertex'), pos = after(vs, 'begin_vertex');
      expect(normal).toContain('vec4 hJ0, hJ1, hJ2; huskJoint( int( aPart + 0.5 ), hJ0, hJ1, hJ2 );');
      expect(normal).toContain('vec3 hRestN = objectNormal; objectNormal = huskTurn( hJ0, hJ1, hJ2, objectNormal );');
      expect(normal).not.toContain('transformed');
      expect(pos).toContain('vec3 hRest = transformed; transformed = huskMove( hJ0, hJ1, hJ2, transformed );');
      expect(pos).not.toContain('huskJoint('); // fetched once, at the normal
      // beginnormal_vertex comes first in three's standard vertex shader, so the normal is turned before defaultnormal_vertex reads it.
      expect(vs.indexOf('huskTurn( hJ0, hJ1, hJ2, objectNormal )')).toBeLessThan(vs.indexOf('#include <defaultnormal_vertex>'));
      expect(vs.indexOf('huskMove( hJ0, hJ1, hJ2, transformed )')).toBeLessThan(vs.indexOf('#include <project_vertex>'));
      expect(added(vs, THREE.ShaderLib.standard.vertexShader), x.customProgramCacheKey()).toEqual(['hJ0', 'hRestN', 'hRest']);
    }
  });

  test('the cracks and the stone\'s grain ride the part: vObj and vObjN are the rest position and normal; the world position (the mist), the lighting and the depth read the posed', () => {
    const m = huskMaterials();
    for (const x of [m.stone, m.root]) {
      const s = patched(x), out = after(s.vertexShader, 'begin_vertex');
      expect(out).toContain('vObj = hRest; vObjN = hRestN; vCore = aCore;');
      expect(out).toContain('vHW = ( hM * vec4( transformed, 1.0 ) ).xyz;'); // after the move: posed
      expect(out.indexOf('transformed = huskMove(')).toBeLessThan(out.indexOf('vHW = ('));
      // The glow reads the rest frame only, against the core's rest place (uCore = CORE_AT): the mockup's aCore, its rest distance.
      const glow = after(s.fragmentShader, 'emissivemap_fragment');
      expect(glow).toContain('float hd = distance( vObj, uCore );');
      expect(glow).toContain('dot( normalize( vObjN ), toC )');
      expect(s.uniforms.uCore.value.toArray()).toEqual([...CORE_AT]);
      // The maps are sampled by uv, which is the vertex's own: they ride the part.
      expect(s.vertexShader).toContain('#include <uv_vertex>');
    }
  });

  test('the shadow walks with the figure: the depth fetches and moves the position as the stone does, word for word, and turns no normal', () => {
    const m = huskMaterials(), vs = patched(m.depth).vertexShader, pos = after(vs, 'begin_vertex');
    expect(pos).toContain('vec4 hJ0, hJ1, hJ2; huskJoint( int( aPart + 0.5 ), hJ0, hJ1, hJ2 );');
    expect(pos).toContain('transformed = huskMove( hJ0, hJ1, hJ2, transformed );');
    expect(after(patched(m.stone).vertexShader, 'begin_vertex')).toContain('transformed = huskMove( hJ0, hJ1, hJ2, transformed );');
    expect(vs).not.toContain('objectNormal = huskTurn');
    // Nothing of the patch between `#ifdef USE_DISPLACEMENTMAP` and its `#endif` (three's depth program wraps beginnormal_vertex there).
    const stock = THREE.ShaderLib.depth.vertexShader, from = vs.indexOf('#ifdef USE_DISPLACEMENTMAP'), to = vs.indexOf('#endif', from);
    expect(from).toBeGreaterThan(0);
    expect(vs.slice(from, to)).toBe(stock.slice(stock.indexOf('#ifdef USE_DISPLACEMENTMAP'), stock.indexOf('#endif', stock.indexOf('#ifdef USE_DISPLACEMENTMAP'))));
    expect(added(vs, stock)).toEqual(['hJ0']);
    // The depth is three's own, packed as RGBA, with nothing patched in its fragment; its one uniform is the joints'.
    expect(m.depth).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(m.depth.depthPacking).toBe(THREE.RGBADepthPacking);
    expect(patched(m.depth).fragmentShader).toBe(THREE.ShaderLib.depth.fragmentShader);
    expect(Object.keys(patched(m.depth).uniforms)).toEqual(['uJoints']);
  });

  test('the core and the halo follow the torso\'s joint (the waist\'s), so the chest\'s glow moves with the chest', () => {
    const { core, halo } = huskMaterials();
    expect(PART.torso).toBe(1);
    for (const x of [core, halo]) expect(x.vertexShader, x.customProgramCacheKey()).toContain(`vec4 hJ0, hJ1, hJ2; huskJoint( ${PART.torso}, hJ0, hJ1, hJ2 );`);
    expect(core.vertexShader).toContain('vec3 transformed = huskMove( hJ0, hJ1, hJ2, position );');
    expect(core.vertexShader).toContain('vec3 objectNormal = huskTurn( hJ0, hJ1, hJ2, normal );');
    expect(halo.vertexShader).toContain(`vec3 at = huskMove( hJ0, hJ1, hJ2, vec3( ${CORE_AT.map(glf).join(', ')} ) );`);
    for (const x of [core, halo]) expect(x.vertexShader).toContain('attribute float aCore;');
  });

  test('one uniform object, the same in all five programs, is what a herd points at its own joint texture (HuskMaterials.joints)', () => {
    const m = huskMaterials();
    expect(m.joints).toEqual({ value: null });
    for (const x of [m.stone, m.root, m.depth]) expect(patched(x).uniforms.uJoints, x.customProgramCacheKey()).toBe(m.joints);
    for (const x of [m.core, m.halo]) expect(x.uniforms.uJoints, x.customProgramCacheKey()).toBe(m.joints);
    const other = huskMaterials(new Surfaces('high', null));
    expect(other.joints).not.toBe(m.joints); // each set of materials its own
  });
});

describe('the glow', () => {
  test('the cracks glow the core\'s green and no brighter than the core (H4)', () => {
    const m = huskMaterials(), u = patched(m.stone).uniforms, core = patched(m.core).uniforms;
    expect(u.uGlowCol).toBe(core.uCol);
    expect(u.uCoreI).toBe(core.uI);
    expect(u.uGlowCol.value.getHex()).toBe(new THREE.Color(CORE_COLOR).getHex());
    expect(core.uI.value).toBe(CORE_I);
    expect(u.uGlow.value.toArray()).toEqual(stoneGlow(false, []));
    expect(glowPeak(CRACK)).toBeLessThanOrEqual(1);
    const fs = patched(m.stone).fragmentShader;
    expect(fs).toContain('clamp( hg + hw, 0.0, 1.0 )'); // glowShare's twin
    // The root's: the core's colour and intensity too, its own shares.
    const r = patched(m.root).uniforms;
    expect(r.uGlowCol).toBe(core.uCol);
    expect(r.uCoreI).toBe(core.uI);
    expect(r.uGlow).not.toBe(u.uGlow);
    expect(r.uGlow.value.toArray()).toEqual(rootGlow(false, []));
    expect(u.uCore.value.toArray()).toEqual([...CORE_AT]);
    expect(r.uCore).toBe(u.uCore);
  });

  test('the glow is the mockup\'s HUSK_FS_GLOW after emissivemap_fragment, each term in the core\'s colour, summed and clamped', () => {
    const fs = patched(huskMaterials().stone).fragmentShader, glow = after(fs, 'emissivemap_fragment');
    for (const line of [
      'float hd = distance( vObj, uCore );',
      'float crack = 1.0 - texture2D( map, vMapUv ).a;',
      'float hg = crack * ( uGlow.x * exp( - hd / max( uGlow.y, 0.01 ) ) + uGlow.w );',
      'vec3 toC = ( uCore - vObj ) / max( hd, 1e-3 );',
      'float hw = uGlow.z * exp( - hd / 0.1 ) * clamp( dot( normalize( vObjN ), toC ) * 0.6 + 0.4, 0.0, 1.0 );',
      'float hs = clamp( hg + hw, 0.0, 1.0 );',
      'totalEmissiveRadiance += uGlowCol * uCoreI * max( vCore, 0.0 ) * hs;',
    ]) expect(glow, line).toContain(line);
    // Added once, after three's emissive and before the lights read it.
    expect(fs.indexOf('totalEmissiveRadiance += uGlowCol')).toBeLessThan(fs.indexOf('RE_Direct( directLight,'));
    expect(fs.indexOf('#include <emissivemap_fragment>')).toBeLessThan(fs.indexOf('totalEmissiveRadiance += uGlowCol'));
    expect(fs.match(/totalEmissiveRadiance \+=/g)).toHaveLength(1);
  });

  test('a bumped face turned from a light gets none of it, as stone.ts\'s', () => {
    const fs = patched(huskMaterials().stone).fragmentShader;
    expect(fs).toContain('directLight.color *= smoothstep( -0.03, 0.1, dot( nonPerturbedNormal, directLight.direction ) );');
    expect(fs).not.toContain('#include <lights_fragment_begin>');
    expect(patched(huskMaterials().root).fragmentShader).toContain('dot( nonPerturbedNormal, directLight.direction )');
  });

  test('the Husk stands in the canyon\'s mist, not its shade (H7): stone.ts\'s mist block without the Yard, CANYON\'s uniforms, no uVisMin or uBounce', () => {
    // stone.ts's own block, as its floor compiles it.
    const floor = mazeMaterials(new Surfaces('high', null), layoutTexture(fixtureLayout().layout)).floor, f = fresh(floor);
    floor.onBeforeCompile(f as never, null as never);
    const mistAt = (fs: string): string => {
      const from = fs.indexOf('{ // the mist'), to = fs.indexOf('#include <tonemapping_fragment>');
      expect(from).toBeGreaterThan(0);
      expect(to).toBeGreaterThan(from);
      return fs.slice(from, to);
    };
    const theirs = mistAt(f.fragmentShader);
    expect(theirs).toContain(' * ( 1.0 - stoneOpen )');
    const want = theirs.replace(' * ( 1.0 - stoneOpen )', '').replaceAll('vWPos', 'vHW');
    const m = huskMaterials();
    for (const x of [m.stone, m.root]) {
      const s = patched(x);
      expect(mistAt(s.fragmentShader), x.customProgramCacheKey()).toBe(want);
      expect(s.uniforms.uMist).toBe(CANYON.uMist);
      expect(s.uniforms.uMistColor).toBe(CANYON.uMistColor);
      expect(s.uniforms.uDim).toBe(CANYON.uDim);
      expect(s.uniforms).not.toHaveProperty('uVisMin');
      expect(s.uniforms).not.toHaveProperty('uBounce');
      expect(s.fragmentShader).not.toMatch(/uVisMin|uBounce|skyVis|stoneOpen/);
      expect(s.fragmentShader).toContain('#include <fog_fragment>'); // fog first's chunks composed with, never replaced
      // vHW is the world position, written in the vertex stage from the rigged position.
      expect(s.vertexShader).toContain('vHW = ( hM * vec4( transformed, 1.0 ) ).xyz;');
    }
  });
});

describe('the core and the halo', () => {
  test('the core fades with the fog: fog on, UniformsLib.fog\'s four uniforms cloned in, three\'s tone mapping, encode and fog chunks, in that order', () => {
    const { core } = huskMaterials();
    expect(core).toBeInstanceOf(THREE.ShaderMaterial);
    expect(core.fog).toBe(true);
    for (const k of Object.keys(THREE.UniformsLib.fog) as (keyof typeof THREE.UniformsLib.fog)[]) {
      expect(core.uniforms[k], k).toBeDefined();
      expect(core.uniforms[k], k).not.toBe(THREE.UniformsLib.fog[k]);
      expect(core.uniforms[k].value, k).toEqual(THREE.UniformsLib.fog[k].value);
    }
    expect(core.uniforms.uCol.value.getHex()).toBe(new THREE.Color(CORE_COLOR).getHex());
    expect(core.uniforms.uI.value).toBe(CORE_I);
    const fs = core.fragmentShader, ends = ['#include <tonemapping_fragment>', '#include <colorspace_fragment>', '#include <fog_fragment>'].map((s) => fs.indexOf(s));
    expect(ends.every((i) => i > 0)).toBe(true);
    expect(ends).toEqual([...ends].sort((a, b) => a - b));
    expect(fs).toContain('#include <fog_pars_fragment>');
    expect(core.vertexShader).toContain('#include <fog_pars_vertex>');
    expect(core.vertexShader).toContain('#include <fog_vertex>');
    // H5: no white. The shading is the core's own green, half at the rim, at the core's intensity and the pulse.
    expect(fs).toContain('float f = clamp( dot( n, v ), 0.0, 1.0 );');
    expect(fs).toContain('vec3 c = mix( uCol * 0.5, uCol, f * f ) * uI * vCore;');
    expect(fs).not.toMatch(/vec3\( 1\.0, 1\.0, 0\.92 \)/);
    // The torso's joint (the rig test), then the instance's matrix.
    expect(core.vertexShader).toContain('mvPosition = instanceMatrix * mvPosition;');
    expect(core.vertexShader.indexOf('huskMove(')).toBeLessThan(core.vertexShader.indexOf('mvPosition = instanceMatrix * mvPosition;'));
    expect(core.vertexShader).toContain('vCore = aCore;');
  });

  test('the halo is added, never fogged toward the fog\'s colour: additive, no depth write, STOCK_TONEMAPPING and no tonemapping_fragment, attenuated by fogDensity', () => {
    const { halo } = huskMaterials();
    expect(halo).toBeInstanceOf(THREE.ShaderMaterial);
    expect(halo.transparent).toBe(true);
    expect(halo.depthWrite).toBe(false);
    expect(halo.blending).toBe(THREE.AdditiveBlending);
    expect(halo.fog).toBe(true);
    const fs = halo.fragmentShader;
    expect(fs).toContain(STOCK_TONEMAPPING);
    expect(fs).not.toContain('#include <tonemapping_fragment>');
    expect(fs).not.toContain('#include <fog_fragment>');
    expect(fs).not.toContain('fog_pars_fragment');
    expect(fs).not.toContain('fogColor');
    expect(fs.indexOf(STOCK_TONEMAPPING)).toBeLessThan(fs.indexOf('#include <colorspace_fragment>'));
    expect(fs).toContain('gl_FragColor = vec4( uCol * uI * vCore * a * vAtt, 1.0 );');
    expect(halo.vertexShader).toContain('uniform float fogDensity;');
    expect(halo.vertexShader).toContain(HALO_FOG);
    expect(halo.vertexShader).toContain('vAtt = haloFog( z );');
    // HALO_FOG is three's FogExp2 factor at the view depth, short of the tail (Task 8's tail: the next test).
    const haloFog = haloFogJs();
    for (const [d, z] of [[0.0582, 10], [0.0582, 20], [0.03, 31], [0.00025, 5]]) expect(haloFog(d, z)).toBeCloseTo(fogLeft(z, d, null), 12);
    expect(HALO_FOG).toMatch(/^float haloFog\( float z \) \{/);
  });

  test('the halo fades as the core does: its attenuation is fogLeft with FOG_TAIL\'s two numbers', () => {
    const { halo, core } = huskMaterials();
    // FOG_TAIL written in as constants (no new uniform), the same two numbers fog first's chunk fades the core by.
    expect(HALO_FOG).toContain(`* ( 1.0 - smoothstep( ${glf(FOG_TAIL.from)}, ${glf(FOG_TAIL.to)}, x ) )`);
    expect(FOG_FIRST_TONEMAPPING).toContain(`smoothstep( ${FOG_TAIL.from.toFixed(2)}, ${FOG_TAIL.to.toFixed(2)}, fogDensity * vFogDepth )`);
    expect(halo.vertexShader).toContain(HALO_FOG);
    expect(Object.keys(halo.uniforms).sort()).toEqual(['fogColor', 'fogDensity', 'fogFar', 'fogNear', 'uCol', 'uI', 'uJoints', 'uSize']);
    // The shader's own function, run: fogLeft(z, density, FOG_TAIL) times the core's own fade at every depth, through the tail and past it.
    expect(HALO_FOG).toContain('* coreFade( x );');
    expect(halo.vertexShader.indexOf(CORE_FADE)).toBeGreaterThan(0);
    expect(halo.vertexShader.indexOf(CORE_FADE)).toBeLessThan(halo.vertexShader.indexOf(HALO_FOG));
    const haloFog = haloFogJs();
    const night = 0.05824;
    for (const [d, z] of [[night, 3], [night, 10], [night, 20], [night, 31.7], [night, 32], [night, 33.5], [night, 34.8], [night, 40], [0.03, 31], [0.00025, 5]]) {
      expect(haloFog(d, z), `${d} at ${z} m`).toBeCloseTo(fogLeft(z, d, FOG_TAIL) * coreFade(z, d, FOG_TAIL), 12);
    }
    expect(haloFog(night, CORE_GONE / night)).toBe(0); // gone where the core is
    expect(haloFog(night, FOG_TAIL.to / night)).toBe(0);
    expect(fogLeft(FOG_TAIL.to / night, night, FOG_TAIL)).toBe(0);
    expect(core.fragmentShader).toContain('#include <tonemapping_fragment>'); // the core takes the tail through fog first's chunk
  });

  test('the core fades by its own tail, ahead of fog first\'s (Task 9 round 2): coreFade(fogDensity · vFogDepth) on c under FOG_EXP2, before the tone mapping, FOG_TAIL.from and CORE_GONE as constants', () => {
    const { core } = huskMaterials();
    const fs = core.fragmentShader;
    expect(CORE_FADE).toBe(`float coreFade( float x ) {\n  return 1.0 - smoothstep( ${glf(FOG_TAIL.from)}, ${glf(CORE_GONE)}, x );\n}`);
    expect(fs).toContain(CORE_FADE);
    const fade = '#if defined( USE_FOG ) && defined( FOG_EXP2 )\n  c *= coreFade( fogDensity * vFogDepth );\n  #endif';
    expect(fs).toContain(fade);
    expect(fs.indexOf('vec3 c = mix(')).toBeLessThan(fs.indexOf(fade));
    expect(fs.indexOf(fade)).toBeLessThan(fs.indexOf('gl_FragColor = vec4( c, 1.0 );'));
    expect(fs.indexOf(fade)).toBeLessThan(fs.indexOf('#include <tonemapping_fragment>')); // fog first mixes the fog in there, after
    expect(fs.indexOf(CORE_FADE)).toBeLessThan(fs.indexOf('void main()'));
    expect(fs.indexOf('#include <fog_pars_fragment>')).toBeLessThan(fs.indexOf(fade)); // fogDensity and vFogDepth declared
    // No new uniform, define or key: the same five programs (the programs' tests), the core's uniforms as they were.
    expect(Object.keys(core.uniforms).sort()).toEqual(['fogColor', 'fogDensity', 'fogFar', 'fogNear', 'uCol', 'uI', 'uJoints']);
    expect(core.defines ?? {}).toEqual({});
    expect(core.customProgramCacheKey()).toBe(HUSK_KEYS.core);
    // The shader's own function, run, is glow.ts's coreFade at every depth.
    const fn = new Function('x', 'smoothstep', /\{([\s\S]*)\}/.exec(CORE_FADE)![1]) as (x: number, s: typeof smoothstep) => number;
    const night = 0.05824;
    for (const z of [0, 10, 30, 31.7, 32, 33, 33.9, 34, 35, 40]) expect(fn(night * z, smoothstep), `${z} m`).toBeCloseTo(coreFade(z, night, FOG_TAIL), 12);
  });

  test('the cracks and the wrap fade with the core (Task 9 fix round 1, H4): the stone\'s and the root\'s glow × coreFade(fogDensity · vFogDepth) under FOG_EXP2, before the lights and the mist, CORE_FADE as constants', () => {
    const m = huskMaterials(), night = 0.05824;
    const fade = '#if defined( USE_FOG ) && defined( FOG_EXP2 )\n  hs *= coreFade( fogDensity * vFogDepth );\n  #endif';
    for (const [name, mat, key] of [['stone', m.stone, HUSK_KEYS.stone], ['root', m.root, HUSK_KEYS.root]] as const) {
      const s = patched(mat), fs = s.fragmentShader, glow = after(fs, 'emissivemap_fragment');
      // No new uniform, define or key: the patch's uniforms, three's own define and the key as they were.
      expect(Object.keys(s.uniforms).sort(), name).toEqual(['uCore', 'uCoreI', 'uDim', 'uGlow', 'uGlowCol', 'uJoints', 'uMist', 'uMistColor']);
      expect(mat.defines, name).toEqual({ STANDARD: '' });
      expect(mat.customProgramCacheKey(), name).toBe(key);
      // The fade on the glow's clamped sum, once, then the sum into the emissive: the same factor the core's light takes.
      expect(glow, name).toContain(fade);
      expect(fs.split(fade), name).toHaveLength(2);
      expect(glow.indexOf('float hs = clamp( hg + hw, 0.0, 1.0 );'), name).toBeLessThan(glow.indexOf(fade));
      expect(glow.indexOf(fade), name).toBeLessThan(glow.indexOf('totalEmissiveRadiance += uGlowCol * uCoreI * max( vCore, 0.0 ) * hs;'));
      expect(fs.indexOf(fade), name).toBeLessThan(fs.indexOf('RE_Direct( directLight,'));
      expect(fs.indexOf(fade), name).toBeLessThan(fs.indexOf('#include <tonemapping_fragment>')); // fog first mixes the fog in there
      // CORE_FADE once, before main(); fogDensity and vFogDepth are three's (fog_pars_fragment), written by fog_vertex.
      expect(fs.split(CORE_FADE), name).toHaveLength(2);
      expect(fs.indexOf(CORE_FADE), name).toBeLessThan(fs.indexOf('void main()'));
      expect(fs.indexOf('#include <fog_pars_fragment>'), name).toBeLessThan(fs.indexOf(fade));
      expect(THREE.ShaderChunk.fog_pars_fragment).toMatch(/varying float vFogDepth;[\s\S]*uniform float fogDensity;/);
      expect(s.vertexShader, name).toContain('#include <fog_vertex>');
      // The shader's own function, run, is glow.ts's coreFade at every depth: the cracks go where the core does.
      const own = /float coreFade\( float x \) \{([\s\S]*?)\n\}/.exec(fs);
      expect(own, name).not.toBeNull();
      const fn = new Function('x', 'smoothstep', own![1]) as (x: number, s: typeof smoothstep) => number;
      for (const z of [0, 10, 30, 31.7, 32, 33, 33.9, 34, 34.5, 34.85, 40]) {
        expect(fn(night * z, smoothstep), `${name} at ${z} m`).toBeCloseTo(coreFade(z, night, FOG_TAIL), 12);
      }
      expect(fn(CORE_GONE, smoothstep), name).toBe(0);
    }
  });

  test('the halo has fog uniforms to write: fogColor, fogDensity, fogNear and fogFar are its own clones, not UniformsLib\'s objects', () => {
    const { halo, core } = huskMaterials();
    for (const k of ['fogColor', 'fogDensity', 'fogNear', 'fogFar'] as const) {
      expect(halo.uniforms[k], k).toBeDefined();
      expect(halo.uniforms[k], k).not.toBe(THREE.UniformsLib.fog[k]);
      expect(halo.uniforms[k], k).not.toBe(core.uniforms[k]);
    }
    expect(halo.uniforms.fogColor.value).toBeInstanceOf(THREE.Color);
    expect(halo.uniforms.fogColor.value).not.toBe(THREE.UniformsLib.fog.fogColor.value);
    // What three's refreshFogUniforms does on every material with fog on: it must find somewhere to write.
    const fog = new THREE.FogExp2(0x1e2a48, 0.0582);
    expect(() => { fog.color.getRGB(halo.uniforms.fogColor.value); halo.uniforms.fogDensity.value = fog.density; }).not.toThrow();
    expect(THREE.UniformsLib.fog.fogDensity.value).toBe(0.00025);
    halo.uniforms.fogDensity.value = 0.00025;
    expect(halo.uniforms.uCol).toBe(core.uniforms.uCol); // one green for the core, its cracks and its halo
    expect(halo.uniforms.uI).not.toBe(core.uniforms.uI);
    expect(halo.uniforms.uI.value).toBe(HALO.i);
    expect(halo.uniforms.uSize.value).toBe(HALO.size);
  });

  test('the halo\'s hole is the core\'s own disc (ruling 3): HALO_EDGE written in, vHole holeAt\'s from the shader\'s own line, the weight haloA\'s on the axis', () => {
    const { halo } = huskMaterials(), fs = halo.fragmentShader, vs = halo.vertexShader;
    expect(Number(/const float HALO_EDGE = ([\d.]+);/.exec(fs)![1])).toBe(HALO.edge);
    expect(fs).not.toContain('HALO_HOLE');
    // The hole's radius, the vertex shader's own line run: holeAt at every distance. No uniform: CORE_R written in, uSize the card's.
    const holeExpr = /vHole = ([^;]+);/.exec(vs)![1];
    const holeOf = new Function('d', 'uSize', 'sqrt', 'max', 'min', `return ${holeExpr};`) as
      (d: number, size: number, sq: typeof Math.sqrt, mx: typeof Math.max, mn: typeof Math.min) => number;
    for (const m of [1, 1.5, 3, 10, 12, 20, 35]) expect(holeOf(m, HALO.size, Math.sqrt, Math.max, Math.min), `${m} m`).toBeCloseTo(holeAt(m), 12);
    // The weight, the fragment's own line run, on the view axis (q = vUv, r its length).
    const expr = /float a = ([^;]+);/.exec(fs)![1];
    expect(expr).toBe('exp( - r2 * 6.0 ) * ( 1.0 - smoothstep( 0.55, 1.0, r2 ) ) * smoothstep( vHole * HALO_EDGE, vHole, r )');
    const weight = new Function('r', 'r2', 'vHole', 'HALO_EDGE', 'exp', 'smoothstep', `return ${expr};`) as
      (r: number, r2: number, hole: number, edge: number, exp: (x: number) => number, s: typeof smoothstep) => number;
    for (const m of [3, 12]) {
      const hole = holeAt(m);
      for (const r of [0, 0.5 * hole, HALO.edge * hole, 0.9 * hole, hole, 1.3 * hole, 0.3, 0.5, 0.8, 1]) {
        expect(weight(r, r * r, hole, HALO.edge, Math.exp, smoothstep), `${m} m, r ${r}`).toBeCloseTo(haloA(r, hole), 12);
      }
    }
    expect(Object.keys(halo.uniforms)).not.toContain('uHole');
  });

  test('off the view axis the hole follows the core\'s ellipse (ruling 1, ledger 98): stretched by d / −c.z along the way out from the axis only; the fog by the view depth', () => {
    const { halo } = huskMaterials(), vs = halo.vertexShader, fs = halo.fragmentShader;
    expect(vs).toContain('float d = length( c.xyz ), z = max( - c.z, 1e-3 );');
    expect(vs).toContain('vStretch = d / z;');
    expect(vs).toContain('vDir = c.xy / max( length( c.xy ), 1e-4 );');
    expect(vs).toContain('vAtt = haloFog( z );');
    expect(fs).toContain('vec2 q = vUv - vDir * dot( vUv, vDir ) * ( 1.0 - 1.0 / vStretch );');
    expect(fs).toContain('r = length( q )');
    // All read the core's centre before it is pulled toward the eye.
    const pull = vs.indexOf('c.xyz += normalize( - c.xyz ) * min( 0.4, d * 0.5 );');
    for (const line of ['vStretch = d / z;', 'vDir = c.xy', 'vHole = ', 'vAtt = haloFog( z );']) expect(vs.indexOf(line), line).toBeLessThan(pull);
    expect(vs).toContain('vUv = uv * 2.0 - 1.0; c.xy += vUv * uSize;');
    expect(vs).toContain(`vec3 at = huskMove( hJ0, hJ1, hJ2, vec3( ${CORE_AT.map((x) => (Number.isInteger(x) ? `${x}.0` : String(x))).join(', ')} ) );`); // on the chest (the rig's test)
    expect(vs).toContain('c = instanceMatrix * c;');
    // The pure twin.
    expect(holeStretch(0, 0, -10)).toBe(1);
    expect(holeStretch(10 * Math.sin(Math.PI / 4), 0, -10 * Math.cos(Math.PI / 4))).toBeCloseTo(Math.SQRT2, 12);
  });

  test('the hole meets the core\'s rim on and off the axis: every silhouette point within 15 % of it out to 60°, 1 m to 35 m, within 2 % from 3 m out to 30°', () => {
    // The core's sphere at distance m, θ off the view axis: its silhouette's rays (half-angle asin(R / m) about its centre) meet
    // the halo's card, which faces the image plane at the pulled centre. Each lands at a card point p; the shader un-stretches
    // p's radial part (along c.xy) by vStretch, and its length over vHole says where the rim falls against the hole.
    const rim = (m: number, th: number, radial: boolean): [number, number] => {
      const c = [m * Math.sin(th), 0, -m * Math.cos(th)], k = 1 - Math.min(0.4, m * 0.5) / m, cp = c.map((v) => v * k);
      const stretch = holeStretch(c[0], c[1], c[2]), hole = holeAt(m), dir = th > 0 ? [1, 0] : [0, 0];
      const al = Math.asin(CORE_R / m), u0 = c.map((v) => v / m), e1 = [Math.cos(th), 0, Math.sin(th)], e2 = [0, 1, 0];
      let lo = Infinity, hi = 0;
      for (let i = 0; i < 256; i++) {
        const ph = (i / 256) * 2 * Math.PI;
        const u = [0, 1, 2].map((j) => Math.cos(al) * u0[j] + Math.sin(al) * (Math.cos(ph) * e1[j] + Math.sin(ph) * e2[j]));
        const t = cp[2] / u[2], x = (u[0] * t - cp[0]) / HALO.size, y = (u[1] * t - cp[1]) / HALO.size;
        const rad = x * dir[0] + y * dir[1], f = radial ? 1 - 1 / stretch : 0;
        const r = radial ? Math.hypot(x - dir[0] * rad * f, y - dir[1] * rad * f) / hole : Math.hypot(x, y) / (hole * stretch);
        lo = Math.min(lo, r);
        hi = Math.max(hi, r);
      }
      return [lo, hi];
    };
    for (const m of [1, 2, 3, 5, 10, 20, 35]) {
      for (const deg of [0, 10, 16, 30, 45, 60]) {
        const [lo, hi] = rim(m, (deg * Math.PI) / 180, true);
        expect(lo, `${m} m, ${deg}°`).toBeGreaterThanOrEqual(HALO.edge);
        expect(hi, `${m} m, ${deg}°`).toBeLessThanOrEqual(1.15);
        if (m >= 3 && deg <= 30) {
          expect(lo, `${m} m, ${deg}°`).toBeGreaterThanOrEqual(0.98);
          expect(hi, `${m} m, ${deg}°`).toBeLessThanOrEqual(1.02);
        }
      }
    }
    // Why only the radial part: a hole stretched every way leaves the rim's sides 13 % inside it at 30°, a dark gap.
    expect(rim(10, Math.PI / 6, false)[0]).toBeLessThan(0.87);
  });
});

describe('the settings', () => {
  test('a setting changes uniforms only, twice in a row (Review Focus 3)', () => {
    const m = huskMaterials(new Surfaces('high', null)), hears = huskHears(m), before = programsOf(m);
    for (const v of [LOW, HIGH, LOW, MEDIUM, MEDIUM]) hears.graphics!(v);
    expect(programsOf(m)).toEqual(before);
    expect(m.stone.normalScale.x).toBe(2.2); // MEDIUM last: relief on
    expect(m.root.normalScale.x).toBe(1.3);
    hears.graphics!(LOW);
    expect(programsOf(m)).toEqual(before);
    expect(m.stone.normalScale.x).toBe(0);
    expect(m.stone.normalScale.y).toBe(0);
    expect(m.root.normalScale.toArray()).toEqual([0, 0]);
    expect(patched(m.stone).uniforms.uGlow.value.z).toBe(0);
    expect(patched(m.root).uniforms.uGlow.value.z).toBe(0);
    expect(patched(m.halo).uniforms.uI.value).toBeCloseTo(HALO.i * HALO.noGlow, 9);
    hears.graphics!(HIGH);
    expect(programsOf(m)).toEqual(before);
    expect(m.stone.normalScale.toArray()).toEqual([2.2, 2.2]);
    expect(patched(m.stone).uniforms.uGlow.value.toArray()).toEqual(stoneGlow(false, []));
    expect(patched(m.root).uniforms.uGlow.value.toArray()).toEqual(rootGlow(false, []));
    expect(patched(m.halo).uniforms.uI.value).toBe(HALO.i);
  });

  test('Detail distance sets the relief and the wrap; Glow sets the halo; nothing else moves', () => {
    const m = huskMaterials(new Surfaces('high', null)), hears = huskHears(m);
    hears.graphics!({ ...HIGH, detail: 'near' });
    expect(m.stone.normalScale.x).toBe(0);
    expect(patched(m.stone).uniforms.uGlow.value.toArray()).toEqual(stoneGlow(true, []));
    expect(patched(m.halo).uniforms.uI.value).toBe(HALO.i); // Glow still on
    hears.graphics!({ ...LOW, detail: 'far' });
    expect(m.stone.normalScale.x).toBe(2.2);
    expect(patched(m.stone).uniforms.uGlow.value.z).toBe(CRACK.wrap);
    expect(patched(m.halo).uniforms.uI.value).toBeCloseTo(HALO.i * HALO.noGlow, 9); // Glow off
    // What they never touch: the core's intensity, the colour, the core's centre, the canyon's mist.
    const s = patched(m.stone).uniforms, mist = CANYON.uMist.value.toArray();
    expect(s.uCoreI.value).toBe(CORE_I);
    expect(s.uGlowCol.value.getHex()).toBe(new THREE.Color(CORE_COLOR).getHex());
    expect(s.uCore.value.toArray()).toEqual([...CORE_AT]);
    expect(CANYON.uMist.value.toArray()).toEqual(mist);
    for (const x of five(m)) expect(x.visible).toBe(true);
  });

  test('the uniforms a program reads are the objects the Aware writes: one compile and the next see the same', () => {
    const m = huskMaterials(), a = patched(m.stone).uniforms, b = patched(m.stone).uniforms;
    for (const k of ['uCore', 'uGlowCol', 'uCoreI', 'uGlow', 'uMist', 'uMistColor', 'uDim']) expect(b[k], k).toBe(a[k]);
    expect(patched(m.halo).uniforms.uI).toBe(m.halo.uniforms.uI);
  });
});
