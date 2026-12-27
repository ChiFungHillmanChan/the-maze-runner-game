import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { DIRS } from '../../../src/core/grid';
import { setSpec } from '../../../src/render/gfx/paint/sets';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import {
  CURTAIN_RAG, CURTAIN_RAG_UP, CURTAIN_REPEAT, CURTAIN_SHARE, CURTAIN_STRIP, CURTAIN_TAPER, IVY_CLIMB, IVY_DROP, curtainShare, ivyGeo,
  ivyMaterial, ivyReach, placeCurtain,
} from '../../../src/render/maze/farIvy';
import { fixtureLayout, ivyReach as layoutReach } from '../../../src/render/maze/pure/layout';
import { layoutTexture } from '../../../src/render/maze/stone';
import { drawCost } from '../drawCost';
import { curtainCoverage } from './curtainCoverage';

// The far ivy (stage 3 Task 9): the curtain on every ivied face, at any distance. How far it drops or climbs, the card it is
// drawn on, and its material: the mockup's M.ivyCurtain, cut out, two-sided, one program, laid in strips as the mockup's
// curtain cards are, so it covers the wall as the mockup's does near and far.

const std = () => ({ uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
const compiled = (m: THREE.Material) => { const s = std(); m.onBeforeCompile(s as never, null as never); return s; };
const lt = layoutTexture(fixtureLayout().layout);
const box = (g: THREE.BufferGeometry): THREE.Box3 => (g.computeBoundingBox(), g.boundingBox!.clone());
/** The shader's curtainHash, in JS (doubles for its floats: the same spread). */
const fract = (x: number): number => x - Math.floor(x);
const curtainHash = (x: number, y: number): number => {
  let q = [fract(x * 0.1031), fract(y * 0.1031), fract(x * 0.1031)];
  const d = q[0] * (q[1] + 33.33) + q[1] * (q[2] + 33.33) + q[2] * (q[0] + 33.33);
  q = q.map((v) => v + d);
  return fract((q[0] + q[1]) * q[2]);
};
const stripped = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('how far the ivy reaches', () => {
  test('ivy drops 14 to 29 m and climbs 3 to 9 m, the same for a face every time, without the seeded stream', () => {
    expect(IVY_DROP).toEqual([14, 29]); expect(IVY_CLIMB).toEqual([3, 9]); expect(CURTAIN_REPEAT).toBe(1.6);
    for (let f = 0; f < 500; f++) {
      const d = ivyReach(f, true, 7), c = ivyReach(f, false, 7);
      expect(d).toBeGreaterThanOrEqual(14); expect(d).toBeLessThanOrEqual(29); expect(c).toBeGreaterThanOrEqual(3); expect(c).toBeLessThanOrEqual(9);
      expect(ivyReach(f, true, 7)).toBe(d);
    }
    expect(new Set(Array.from({ length: 50 }, (_, f) => Math.round(ivyReach(f, true, 7)))).size).toBeGreaterThan(8);
    // asked for in any order, a face gets the same answer
    const fwd = Array.from({ length: 40 }, (_, f) => ivyReach(f, f % 2 === 0, 3));
    const back = Array.from({ length: 40 }, (_, i) => 39 - i).map((f) => ivyReach(f, f % 2 === 0, 3)).reverse();
    expect(back).toEqual(fwd);
  });

  test('a face reaches as far as the near leaves on it think it does: the layout\'s reach, face = cell · 4 + side (N, E, S, W)', () => {
    for (const seed of [1, 7, 123456]) for (const cell of [0, 17, 480, 960]) DIRS.forEach((side, i) => {
      for (const hanging of [true, false]) expect(ivyReach(cell * 4 + i, hanging, seed)).toBe(layoutReach(seed, cell, side, hanging));
    });
    expect(ivyReach(400, true, 8)).not.toBe(ivyReach(400, true, 7)); // the run's seed counts
    let lo = Infinity, hi = -Infinity;
    for (let f = 0; f < 4000; f++) { const d = ivyReach(f, true, 11); lo = Math.min(lo, d); hi = Math.max(hi, d); }
    expect(lo).toBeLessThan(14.05); expect(hi).toBeGreaterThan(28.95); // the whole range is used
  });

  test("a Yard face's curtain hangs to the Yard's reach", () => {
    const o = new THREE.Object3D();
    placeCurtain({ cell: 400, side: 'N', hanging: true, slide: 0, scale: 1.2, yard: true }, 7, o);
    expect(o.scale.y).toBe(ivyReach(1600, true, 7, true));
    expect(o.scale.y).toBeGreaterThanOrEqual(22);
    placeCurtain({ cell: 400, side: 'N', hanging: true, slide: 0, scale: 1.2 }, 7, o);
    expect(o.scale.y).toBe(ivyReach(1600, true, 7));
    expect(ivyReach(1600, true, 7, true)).not.toBe(ivyReach(1600, true, 7));
  });
});

describe('the curtain\'s card', () => {
  test('the ivy card hangs from its top edge: y from −1 to 0, 1 m wide, two triangles', () => {
    const g = ivyGeo(), b = box(g);
    expect([b.min.x, b.max.x, b.min.y, b.max.y]).toEqual([-0.5, 0.5, -1, 0]);
    expect(g.index!.count / 3).toBe(2);
  });

  test('the curtain\'s top rows are at the top of the drawn card: v 0 on the hanging edge, the card\'s own row order (unflipped)', () => {
    const m = ivyMaterial(new Surfaces('high', null), lt), map = m.map!;
    expect(setSpec('mazeivycurtain')?.kind).toBe('card');
    expect(map).toBeInstanceOf(THREE.DataTexture);
    expect(map.flipY).toBe(false); // row 0 of the painted curtain is v 0
    // Hung under a cap 20 m long and 2.6 m wide, and climbing 6 m turned over, as maze.ts turns today's ivy
    const g = ivyGeo(), p = g.getAttribute('position'), uv = g.getAttribute('uv');
    const hung = new THREE.Matrix4().compose(new THREE.Vector3(0, 29.62, 0), new THREE.Quaternion(), new THREE.Vector3(2.6, 20, 1));
    const climb = new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)), new THREE.Vector3(2.6, 6, 1));
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(hung);
      expect(uv.getY(i)).toBe(v.y > 20 ? 0 : 1); // the top, under the cap, is row 0; the foot, 20 m down, the last row
      v.fromBufferAttribute(p, i).applyMatrix4(climb);
      expect(uv.getY(i)).toBe(v.y < 3 ? 0 : 1); // climbing, row 0 is at its foot, where it starts
    }
    // and the shader counts its copies down from v 0 by the instance's length: the top is row 0 at any length
    const vs = compiled(m).vertexShader;
    expect(vs).toContain('vCurtainLen = length( instanceMatrix[ 1 ].xyz );');
    expect(vs).toContain(`vMapUv.y = vMapUv.y * vCurtainLen / ${CURTAIN_REPEAT};`);
  });
});

describe('the curtain\'s material', () => {
  test('the curtain is cut out, two-sided, keeps one program key, casts nothing of its own, and keeps both sides lit', () => {
    const s = new Surfaces('high', null), m = ivyMaterial(s, lt);
    expect(m.alphaTest).toBe(0.5); expect(m.side).toBe(THREE.DoubleSide); expect(m.customProgramCacheKey()).toContain('curtain');
    expect(m.transparent).toBe(false); // cut out, not blended: one draw although two-sided
    expect(m.customProgramCacheKey()).toBe(m.customProgramCacheKey());
    expect(ivyMaterial(new Surfaces('low', null), lt).customProgramCacheKey()).toBe(m.customProgramCacheKey());
    expect(m.customProgramCacheKey()).toBe(`mz:${JSON.stringify({ keep: true, curtain: CURTAIN_REPEAT })}:strips:leafglow`);
    expect(m.map).toBe(s.set('mazeivycurtain').map);
    const fs = compiled(m).fragmentShader;
    expect(fs).toContain('float faceDirection = 1.0;'); // both sides lit as the front
    expect(fs).not.toContain('nonPerturbedNormal, directLight.direction');
    // A curtain mesh is one draw, and casts no shadow (the mockup's curtains cast none)
    const mesh = new THREE.InstancedMesh(ivyGeo(), m, 5);
    expect(drawCost(mesh)).toEqual({ draws: 1, casting: 0, triangles: 10 });
  });

  test('the patch finds every piece it replaces, on top of the stone\'s, and says which it did not', () => {
    const m = ivyMaterial(new Surfaces('high', null), lt);
    expect(() => compiled(m)).not.toThrow();
    const s = compiled(m);
    expect(s.fragmentShader).toContain('vec4 sampledDiffuseColor = curtainMap( pUv );');
    expect(s.fragmentShader).not.toContain('texture2D( map, pUv )');
    expect(s.vertexShader).toContain('vCurtainW = length( instanceMatrix[ 0 ].xyz );');
    // the stone's own curtain is still there: its ragged foot at the card's length
    expect(s.fragmentShader).toContain('float len = vCurtainLen, down = vMapUv.y * 1.6;');
    const broken = std(); broken.fragmentShader = broken.fragmentShader.replace('void main() {', 'void main(){');
    expect(() => m.onBeforeCompile(broken as never, null as never)).toThrow(/void main\(\) \{/);
    // every uniform the strips read is the stone's: the noise and the canyon by reference, nothing new to set per frame
    expect(s.uniforms.tIrradiance.value).toBe(lt.light.texture);
    expect(Object.keys(s.uniforms).filter((k) => !['tLayout', 'uLayoutN', 'tDetail', 'tIrradiance'].includes(k) && !k.startsWith('u'))).toEqual([]);
  });

  test('the strips are the mockup\'s curtain cards: about 0.6 m across, about 0.3 m apart, inset from the card\'s edges, shorter to them', () => {
    expect(CURTAIN_STRIP).toBe(0.6); expect(CURTAIN_TAPER).toBe(0.45);
    const fs = compiled(ivyMaterial(new Surfaces('high', null), lt)).fragmentShader;
    expect(fs).toContain('const float CURTAIN_STRIP = 0.6;');
    expect(fs).toContain('n = max( 1.0, floor( 2.0 * w / CURTAIN_STRIP + 0.5 ) - 1.0 ), pitch = w / ( n + 1.0 );');
    expect(fs).toContain('textureGrad( map,'); // one mip for a strip's texel however its neighbour lies: no seam
    expect(fs).toContain('curtainStrip( c.x, 0.0, n, pitch, gx, gy, down, ragA, seed )');
    expect(fs).toContain('curtainStrip( c.x - 0.5, 1.0, n, pitch, gx, gy, down, ragB, seed )');
    expect(stripped(fs)).not.toMatch(/\bhalf\b/); // a word GLSL ES keeps for itself
    // today's widths (IVY_W 2.6 m at scale 0.7 to 1.3): 5 to 10 strips, each 0.58 to 0.62 m
    for (const w of [1.82, 2.6, 3.38]) {
      const n = Math.max(1, Math.round((2 * w) / CURTAIN_STRIP) - 1), pitch = w / (n + 1);
      expect(2 * pitch).toBeGreaterThan(0.55); expect(2 * pitch).toBeLessThan(0.65);
    }
  });

  test('the leafy clumps and the final fringe share the two filtered noise reads', () => {
    const fs = stripped(compiled(ivyMaterial(new Surfaces('high', null), lt)).fragmentShader);
    expect(fs.match(/texture2D\( tDetail,/g)).toHaveLength(2);
    expect(fs).toContain('curtainFringe = 0.5 * ( coverA.g + coverB.g )');
    expect(fs).toContain('float rag = curtainFringe;');
    expect(fs.indexOf('float rag = curtainFringe;')).toBeGreaterThan(fs.indexOf('sampledDiffuseColor = curtainMap( pUv )'));
  });

  test('no two strips repeat in step: each reads the curtain at its own phase down it, so a face is no lattice a pitch across', () => {
    const fs = compiled(ivyMaterial(new Surfaces('high', null), lt)).fragmentShader;
    expect(fs).toContain('textureGrad( map, vec2( u, down / CURTAIN_COPY + curtainHash( vec2( k + 0.75, seed ) ) ), gx, gy )');
    // the phases spread over the copy: across a face's strips, and from face to face
    for (const seed of [0, 13, 512, 1023].map((s) => s * (97 / 1024))) {
      const phases = Array.from({ length: 10 }, (_, k) => curtainHash(k + 0.75, seed));
      expect(new Set(phases.map((p) => Math.round(p * 50))).size, `seed ${seed}: ${phases}`).toBeGreaterThan(6);
      expect(Math.max(...phases) - Math.min(...phases)).toBeGreaterThan(0.5);
      for (let k = 1; k < 10; k++) expect(Math.abs(phases[k] - phases[k - 1])).toBeGreaterThan(1e-3); // neighbours differ
    }
  });

  test('a curtain\'s hashes take a whole-number seed, the same in every pixel of it: the varying is rounded, never hashed raw', () => {
    const s = compiled(ivyMaterial(new Surfaces('high', null), lt)), vs = stripped(s.vertexShader), fs = stripped(s.fragmentShader);
    expect(vs).toContain('vCurtainSeed = floor( curtainHash3( curtainM[ 3 ].xyz ) * 1024.0 );');
    expect(fs).toContain('float seed = floor( vCurtainSeed + 0.5 ) * ( 97.0 / 1024.0 );');
    // the fragment reads the varying once, rounded: its declaration and that line
    expect(fs.match(/vCurtainSeed/g)).toHaveLength(2);
    expect(fs).not.toContain('vCurtainSeed * 97.0');
    for (const use of ['curtainHash( vec2( k, seed ) )', 'curtainHash( vec2( k + 0.5, seed + 3.0 ) )', 'seed + 5.0 ) ) < 0.5']) expect(fs).toContain(use);
  });

  test('a strip hangs 0.4 to 1 of the reach, most of them long, as the mockup\'s strands do', () => {
    expect(CURTAIN_SHARE).toEqual({ least: 0.4, power: 0.4 });
    expect(curtainShare(0)).toBeCloseTo(0.4, 9); expect(curtainShare(1)).toBeCloseTo(1, 9);
    const shares = Array.from({ length: 1000 }, (_, i) => curtainShare((i + 0.5) / 1000)).sort((a, b) => a - b);
    expect(shares[500]).toBeGreaterThan(0.8); expect(shares[500]).toBeLessThan(0.9); // the strands' median, 0.84
    const fs = compiled(ivyMaterial(new Surfaces('high', null), lt)).fragmentShader;
    expect(fs).toContain('const float CURTAIN_LEAST = 0.4;'); expect(fs).toContain('const float CURTAIN_POWER = 0.4;');
    expect(fs).toContain('float share = CURTAIN_LEAST + ( 1.0 - CURTAIN_LEAST ) * pow( curtainHash( vec2( k + 0.5, seed + 3.0 ) ), CURTAIN_POWER );');
  });

  test('turned over to climb, a curtain\'s top is a shallow fringe, not needles: its ragged edge is shallower than a hanging foot\'s', () => {
    expect(CURTAIN_RAG).toBe(1.6); expect(CURTAIN_RAG_UP).toBeLessThan(CURTAIN_RAG / 2);
    const s = compiled(ivyMaterial(new Surfaces('high', null), lt));
    expect(s.vertexShader).toContain('vCurtainRag = curtainM[ 1 ].y < 0.0 ? CURTAIN_RAG_UP : CURTAIN_RAG;');
    expect(s.vertexShader).toContain(`const float CURTAIN_RAG_UP = ${CURTAIN_RAG_UP};`);
    // the strips' feet and the stone's own foot at the card's length both take the card's depth
    expect(s.fragmentShader).toContain('t.a *= 1.0 - smoothstep( len - 0.2 - rag * vCurtainRag, len - rag * vCurtainRag, down );');
    expect(s.fragmentShader).toContain('diffuseColor.a *= 1.0 - smoothstep( len - 0.2 - rag * vCurtainRag, len - rag * vCurtainRag, down );');
    expect(stripped(s.fragmentShader)).not.toContain('rag * 1.6');
    // which is which: a hung card's y column points up, a climbing one's (turned over) down
    const hung = new THREE.Matrix4().compose(new THREE.Vector3(0, 29.62, 0), new THREE.Quaternion(), new THREE.Vector3(2.6, 20, 1));
    const climb = new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)), new THREE.Vector3(2.6, 6, 1));
    expect(hung.elements[5]).toBeGreaterThan(0); expect(climb.elements[5]).toBeLessThan(0);
  });
});

describe('how much of the wall the curtain hides, near and far, against the mockup\'s', () => {
  // Face on, at the pictures' 1890 px high and the game's 70° fov, on a face 2.6 m wide hanging 22 m; the curtain's own card
  // painted whole at High, read through its mips (curtainCoverage.ts).
  test('under the coping it hides what the mockup\'s curtain cards hide, at 3, 9 and 30 m alike; down the face, band by band, what its whole ivy hides', () => {
    const r = curtainCoverage();
    for (const d of [3, 9, 30] as const) {
      expect(Math.abs(r.ours[d].top - r.mockup[d].top), `${d} m: ours ${r.ours[d].top}, the mockup's ${r.mockup[d].top}`).toBeLessThan(0.06);
      // it never thins with distance, so the near leaves never take over from less than the far curtain shows
      expect(Math.abs(r.ours[d].top - r.ours[3].top)).toBeLessThan(0.02); expect(Math.abs(r.ours[d].whole - r.ours[3].whole)).toBeLessThan(0.02);
      // Down the face it carries the mockup's ivy, curtains and strands (whose leaves the near detail draws only a share of,
      // and only below LEAF_TOP), not just the curtain cards, which stop at 0.3 to 0.8 of the drop: every 4 m band within
      // 0.07 of the mockup's whole ivy, so the face neither blocks in nor hems where the strands thin out.
      r.ours[d].bands.forEach((b, i) => {
        expect(Math.abs(b - r.mockupIvy[d].bands[i]), `${d} m, ${i * 4}–${i * 4 + 4} m down: ours ${b}, the mockup's ivy ${r.mockupIvy[d].bands[i]}`).toBeLessThan(0.07);
      });
      expect(Math.abs(r.ours[d].whole - r.mockupIvy[d].whole)).toBeLessThan(0.03);
    }
  }, 60_000); // eight faces each of ours, the mockup's cards and its strands, three distances: its own limit, past the 5 s default under load
});
