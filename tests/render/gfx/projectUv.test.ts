import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { createWorld } from '../../../src/core/world';
import { createBeyond } from '../../../src/render/beyond';
import { setSide, setSpec } from '../../../src/render/gfx/paint/sets';
import { paintAll } from '../../../src/render/gfx/painters';
import { LINEAR_MEANS, PROJECT_UV_KEY, flatGain, projectUv, projectUvPatch, projectedUv } from '../../../src/render/gfx/projectUv';
import { createShaft } from '../../../src/render/shaft';
import { StoryPropsView } from '../../../src/render/storyProps';

const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
/** The mockup's own projUV, to hold the port to it. */
const projUV = new Function('THREE', `${html.slice(html.indexOf('function projUV'), html.indexOf('const BX'))}; return projUV;`)(THREE) as
  (g: THREE.BufferGeometry, tile?: number) => THREE.BufferGeometry;
const shaderOf = (id: 'basic' | 'standard') =>
  ({ vertexShader: THREE.ShaderLib[id].vertexShader, fragmentShader: THREE.ShaderLib[id].fragmentShader, uniforms: {} }) as unknown as THREE.WebGLProgramParametersWithUniforms;

/** Each triangle of `g`: its corners in object space and its flat normal, turned to its vertex normals' side. */
function faces(g: THREE.BufferGeometry): Array<{ p: THREE.Vector3[]; n: THREE.Vector3; vn: THREE.Vector3[] }> {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), index = g.getIndex();
  const count = index ? index.count : pos.count;
  const at = (k: number): number => (index ? index.getX(k) : k);
  const out: Array<{ p: THREE.Vector3[]; n: THREE.Vector3; vn: THREE.Vector3[] }> = [];
  for (let t = 0; t + 2 < count; t += 3) {
    const ids = [at(t), at(t + 1), at(t + 2)];
    const p = ids.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i));
    const vn = ids.map((i) => new THREE.Vector3().fromBufferAttribute(nor, i));
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0])).normalize();
    if (n.dot(vn[0].clone().add(vn[1]).add(vn[2])) < 0) n.negate();
    out.push({ p, n, vn });
  }
  return out;
}

/** sRGB byte to linear light. */
const lin = (b: number): number => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

const means = new Map<string, [number, number, number]>();
/** The linear-light mean of a set's albedo, each texel decoded first: the first map's side × side RGBA texels from paintAll(`${set}@${side}`) (as groundSets.test.ts:10–15 reads them). */
function linearMean(set: string, side: number): [number, number, number] {
  const key = `${set}@${side}` as const;
  let m = means.get(key);
  if (!m) {
    const px = paintAll(key), n = side * side * 4, s = [0, 0, 0];
    for (let i = 0; i < n; i += 4) for (let k = 0; k < 3; k++) s[k] += lin(px[i + k]);
    m = [s[0] / (n / 4), s[1] / (n / 4), s[2] / (n / 4)];
    means.set(key, m);
  }
  return m;
}
/**
 * Every side the game paints the set at, so every side its gain is applied to (review 2 m4): Low's and High's
 * (setSide). For the props' three sets and the meadow that is 256 and 512; 64 is no side of theirs, and no one mean holds
 * timber's 64 paint and its 256 within 1 % (they differ by 2.1 %).
 */
const sidesOf = (set: string): number[] => [...new Set((['low', 'high'] as const).map((q) => setSide(setSpec(set)!, q)))].sort((x, y) => x - y);

describe('projectUv: the mockup\'s box projection, in the object\'s metres, its plane chosen per face (PC2)', () => {
  test('on flat-faced shapes, where every vertex normal is its face\'s, projectedUv gives what the mockup\'s projUV gives', () => {
    const out: [number, number] = [0, 0];
    for (const g of [new THREE.BoxGeometry(2.7, 1.9, 0.3), new THREE.IcosahedronGeometry(0.8, 0)]) {
      const want = projUV(g.clone(), 1).getAttribute('uv'), p = g.getAttribute('position'), n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        projectedUv(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), out);
        expect(out[0], `${g.type} ${i} u`).toBeCloseTo(want.getX(i), 6);
        expect(out[1], `${g.type} ${i} v`).toBeCloseTo(want.getY(i), 6);
      }
    }
  });

  test('review S2, a guard on projectedUv only: on every story piece\'s real geometry, its rule never jumps a texture coordinate inside a face', () => {
    const scene = new THREE.Scene(), props = new StoryPropsView(scene), pieces: Array<[string, THREE.BufferGeometry]> = [];
    for (const [id, state] of [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']] as const) {
      props.apply([{ id, state, x: 0, z: 0, yaw: 0 }]);
      pieces.push([`${id} ${state}`, (scene.getObjectByName(`story-${id}`) as THREE.Mesh).geometry]);
    }
    const shaft = createShaft(), beyond = createBeyond(createWorld(7).exit);
    pieces.push(['shaft walls', (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).geometry]);
    pieces.push(['slope', (beyond.group.getObjectByName('slope') as THREE.Mesh).geometry]);
    const a: [number, number] = [0, 0], b: [number, number] = [0, 0];
    const uv = (p: THREE.Vector3, n: THREE.Vector3, out: [number, number]) => projectedUv(p.x, p.y, p.z, n.x, n.y, n.z, out);
    for (const [name, g] of pieces) {
      expect(faces(g).length, name).toBeGreaterThan(0);
      for (const f of faces(g)) {
        for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
          uv(f.p[i], f.n, a); uv(f.p[j], f.n, b);
          // one plane for the face is an orthographic projection: two corners are never farther apart in UV than in space
          expect(Math.hypot(a[0] - b[0], a[1] - b[1]), name).toBeLessThanOrEqual(f.p[i].distanceTo(f.p[j]) + 1e-6);
        }
      }
    }
    // and the rule it replaces (each corner by its own vertex normal) breaks it on the trap's logs: the test bites
    const logs = pieces.find(([n]) => n === 'trap set')![1];
    const smeared = faces(logs).some((f) => { uv(f.p[0], f.vn[0], a); uv(f.p[1], f.vn[1], b); return Math.hypot(a[0] - b[0], a[1] - b[1]) > 3 * f.p[0].distanceTo(f.p[1]); });
    expect(smeared).toBe(true);
    props.dispose(); shaft.dispose(); beyond.dispose();
  });

  test('the patch: the vertex keeps object space after three\'s uv chunk; the fragment picks the face\'s plane and feeds three\'s own map reads', () => {
    const s = shaderOf('standard');
    projectUvPatch(s);
    expect(s.vertexShader.indexOf('vProjP = position;')).toBeGreaterThan(s.vertexShader.indexOf('#include <uv_vertex>'));
    const pars = s.fragmentShader.indexOf('#include <uv_pars_fragment>'), main = s.fragmentShader.indexOf('void main() {');
    for (const w of ['#define vMapUv pMapUv', '#define vNormalMapUv pNormalMapUv', '#define vRoughnessMapUv pRoughnessMapUv', 'uniform mat3 mapTransform;']) {
      expect(s.fragmentShader.indexOf(w), w).toBeGreaterThan(pars);
      expect(s.fragmentShader.indexOf(w), w).toBeLessThan(main);
    }
    expect(s.fragmentShader.indexOf('cross( dFdx( vProjP ), dFdy( vProjP ) )')).toBeGreaterThan(main);
    expect(s.fragmentShader).toContain('#include <map_fragment>'); // three's own read, of the projected UV through the define
  });

  test('it throws, naming itself, where three\'s chunks are missing (a three upgrade fails loudly, once)', () => {
    expect(() => projectUvPatch({ vertexShader: 'void main() {}', fragmentShader: shaderOf('basic').fragmentShader, uniforms: {} } as never)).toThrow(/projectUv/);
    expect(() => projectUvPatch({ vertexShader: shaderOf('basic').vertexShader, fragmentShader: 'void main() {}', uniforms: {} } as never)).toThrow(/projectUv/);
  });

  test('every projected material keys one program, with one shared patch: nothing per material', () => {
    const a = projectUv(new THREE.MeshStandardMaterial()), b = projectUv(new THREE.MeshStandardMaterial({ vertexColors: true }));
    expect([a.customProgramCacheKey(), b.customProgramCacheKey()]).toEqual([PROJECT_UV_KEY, PROJECT_UV_KEY]);
    expect(a.onBeforeCompile).toBe(projectUvPatch);
    expect(b.onBeforeCompile).toBe(projectUvPatch);
  });

  test('review S1: flatGain divides out each set\'s linear-light mean; on the highest-contrast set the lit mean is the authored colour within 2 %', () => {
    const sets = ['mazerock', 'timber', 'bark', 'meadow'];
    for (const s of sets) expect(sidesOf(s), s).toEqual([256, 512]);
    for (const s of sets) for (const side of sidesOf(s)) for (let k = 0; k < 3; k++) {
      expect(Math.abs(LINEAR_MEANS[s][k] / linearMean(s, side)[k] - 1), `${s}@${side} ${k}`).toBeLessThanOrEqual(0.01);
    }
    const contrast = (s: string) => Math.max(...[0, 1, 2].map((k) => linearMean(s, 512)[k] / lin(setSpec(s)!.flat[k])));
    const worst = sets.reduce((x, y) => (contrast(y) > contrast(x) ? y : x)); // the report names it
    const g = flatGain(worst), authored = new THREE.Color(0x706a60); // storyProps.ts:38's STONE
    for (const side of sidesOf(worst)) {
      const m = linearMean(worst, side);
      for (const [k, c] of [authored.r, authored.g, authored.b].entries()) {
        const lit = c * m[k] * [g.r, g.g, g.b][k]; // vertex colour × the painted set × the gain, averaged in linear light
        expect(Math.abs(lit / c - 1), `${worst}@${side} ${k}`).toBeLessThanOrEqual(0.02);
      }
    }
    expect(() => flatGain('nosuchset')).toThrow();
  });
});
