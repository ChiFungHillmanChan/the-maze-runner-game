import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { MainWarm } from '../../../src/render/gfx/mainWarm';
import { ShadowWarm } from '../../../src/render/gfx/shadowWarm';
import { HuskHerd, type HerdFigure } from '../../../src/render/husk/herd';
import { HUSK_KEYS, huskMaterials } from '../../../src/render/husk/materials';
import { JOINT_LEN } from '../../../src/render/husk/pure/joints';
import { HuskMotion } from '../../../src/render/husk/pure/motionDriver';
import type { GlCall } from '../fakeGl';
import { threeOnFakeGlCalls } from '../fakeThree';

// The herd's joint texture on three 0.187's own renderer (the fake GL, fakeThree.ts): the programs it builds, the texture
// each draw binds, and what goes up. Lane huskrig: the pose is a texture fetch, with no program, define or draw of its own.

/** three's WebGLUniforms setter for a sampler2D (its switch on the GL enum's value). */
const SAMPLER_2D = 0x8b5e;

/**
 * A night as the game draws one: PCF shadows from a casting moon, FogExp2, three pool lights, and a camera. Its fake GL
 * reports uJoints active in each program whose shaders declare it (a sampler2D: three's WebGLUniforms then binds its
 * texture at the material's first draw a render), and no other uniform.
 */
function night(): { renderer: THREE.WebGLRenderer; calls: GlCall[]; scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
  const { renderer, calls, methods } = threeOnFakeGlCalls(), gl = renderer.getContext();
  type Shader = { src?: string };
  type Program = { shaders?: Shader[] };
  methods.shaderSource = (shader, src) => { (shader as Shader).src = src as string; return undefined; };
  methods.attachShader = (program, shader) => { ((program as Program).shaders ??= []).push(shader as Shader); return undefined; };
  const joints = (program: unknown): boolean => ((program as Program).shaders ?? []).some((s) => /uniform\s+(?:highp\s+)?sampler2D\s+uJoints\s*;/.test(s.src ?? ''));
  methods.getProgramParameter = (program, pname) => (pname === gl.ACTIVE_UNIFORMS ? (joints(program) ? 1 : 0) : pname === gl.ACTIVE_ATTRIBUTES ? 0 : true);
  methods.getActiveUniform = () => ({ name: 'uJoints', type: SAMPLER_2D, size: 1 });
  methods.getUniformLocation = () => ({});
  renderer.capabilities.maxTextureSize = 4096; // the fake GL answers 8 to every parameter; a real one takes the 39-texel rows
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  scene.fog = new THREE.FogExp2(0x101820, 0.058);
  const moon = new THREE.DirectionalLight();
  moon.castShadow = true;
  moon.position.set(0, 40, 10);
  scene.add(moon, moon.target, camera);
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PointLight(0xbfff9a, 1, 6);
    p.position.set(i, 2, -i);
    scene.add(p);
  }
  return { renderer, calls, scene, camera };
}

/** `n` figures down the corridor, each walking on its own motion (HuskMotion, the seam's), stepped on by step(). */
function walkers(n: number): { figures: HerdFigure[]; step: (dt: number) => void } {
  const motions = Array.from({ length: n }, (_, i) => new HuskMotion(i * 1.7));
  for (const m of motions) m.play('patrol', true);
  const figures = motions.map((m, i): HerdFigure => ({
    shown: true, x: i, z: -5, yaw: 0.3 * i, bodyY: 0, armL: 0, armR: 0, core: 0.82, clock: 1, pose: m.packed,
  }));
  return { figures, step: (dt) => { for (const m of motions) m.update(dt, 2 * dt, 0); } };
}

/** The webgl texture three made for `t` (WebGLTextures' own), once it has gone up. */
const glOf = (r: THREE.WebGLRenderer, t: THREE.Texture): unknown => (r.properties.get(t) as { __webglTexture?: unknown }).__webglTexture;
/** The calls from `from` on named `op`. */
const opsFrom = (calls: readonly GlCall[], from: number, op: string): GlCall[] => calls.slice(from).filter((c) => c.op === op);

describe('the herd on three\'s own renderer', () => {
  test('the same programs as before the joint texture: compile builds 4, the shadow warm the depth\'s (5, the base\'s), and posed frames link none', () => {
    const { renderer, scene, camera } = night(), w = walkers(6), herd = new HuskHerd(8, () => w.figures);
    scene.add(herd.root);
    renderer.compile(scene, camera);
    const compiled = renderer.info.programs!.length;
    new ShadowWarm().warm(renderer, scene, camera);
    new MainWarm().warm(renderer, scene, camera, null);
    const warmed = renderer.info.programs!.length;
    expect([compiled, warmed]).toEqual([4, 5]); // eea02c2's, measured on the base with the same night: 4, then 5
    const keys = renderer.info.programs!.map((p) => p.cacheKey);
    for (const k of Object.values(HUSK_KEYS)) expect(keys.filter((c) => c.includes(k)), k).toHaveLength(1);
    // Frames: the figures walk, one hides, all hide (count 0), all come back; the programs stay the warm's.
    const shown = w.figures as { shown: boolean }[];
    for (let f = 0; f < 30; f++) {
      w.step(1 / 60);
      shown[2].shown = f % 7 !== 3;
      for (const s of shown) if (f === 12) s.shown = false; else if (f === 13) s.shown = true;
      renderer.render(scene, camera);
    }
    expect(renderer.info.programs!.length).toBe(warmed);
    herd.root.removeFromParent();
    herd.dispose();
  });

  test('still 4 colour draws and 2 shadow draws for the whole herd, each one instanced draw of the count', () => {
    const { renderer, calls, scene, camera } = night(), w = walkers(5), herd = new HuskHerd(8, () => w.figures);
    scene.add(herd.root);
    renderer.render(scene, camera); // the first: programs and uploads
    const from = calls.length;
    renderer.render(scene, camera);
    const draws = calls.slice(from).filter((c) => /^draw(Arrays|Elements)Instanced$/.test(c.op));
    expect(draws).toHaveLength(6); // stone and root into the moon's map, then stone, root, core and halo
    for (const d of draws) expect(d.args.at(-1)).toBe(5);
    expect(calls.slice(from).filter((c) => /^draw(Arrays|Elements)$/.test(c.op))).toEqual([]); // nothing of the herd's drawn uninstanced
    herd.root.removeFromParent();
    herd.dispose();
  });

  test('two herds rendered alternately, each in its scene, share the materials\' one uJoints: each render binds its own herd\'s texture, never the other\'s (three uploads a material\'s uniforms at its first draw a render)', () => {
    const a = night(), renderer = a.renderer, calls = a.calls;
    const b = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
    b.scene.fog = a.scene.fog;
    const moonB = new THREE.DirectionalLight();
    moonB.castShadow = true;
    b.scene.add(moonB, moonB.target, b.camera);
    const wa = walkers(3), wb = walkers(4), ha = new HuskHerd(8, () => wa.figures), hb = new HuskHerd(8, () => wb.figures);
    a.scene.add(ha.root);
    b.scene.add(hb.root);
    const m = huskMaterials();
    for (let round = 0; round < 4; round++) {
      for (const [scene, camera, own, other, n] of [[a.scene, a.camera, ha, hb, 3], [b.scene, b.camera, hb, ha, 4]] as const) {
        wa.step(1 / 60);
        wb.step(1 / 60);
        const from = calls.length;
        renderer.render(scene, camera);
        expect(m.joints.value, `round ${round}`).toBe(own.joints);
        const bound = opsFrom(calls, from, 'bindTexture').map((c) => c.args[1]);
        expect(glOf(renderer, own.joints), `round ${round}`).toBeDefined();
        if (round > 0 || own === hb) expect(bound, `round ${round}: its own`).toContain(glOf(renderer, own.joints)); // the other's was bound last
        if (glOf(renderer, other.joints) !== undefined) expect(bound, `round ${round}: never the other's`).not.toContain(glOf(renderer, other.joints));
        const draws = calls.slice(from).filter((c) => /^draw(Arrays|Elements)Instanced$/.test(c.op));
        expect(draws.map((d) => d.args.at(-1)), `round ${round}`).toEqual([n, n, n, n, n, n]);
      }
    }
    for (const h of [ha, hb]) { h.root.removeFromParent(); h.dispose(); }
  });

  test('the texture goes up whole, once a render that packs a figure (one texSubImage2D of JOINT_LEN · 3 by capacity), allocated once; nothing at count 0', () => {
    const { renderer, calls, scene, camera } = night(), w = walkers(3), herd = new HuskHerd(8, () => w.figures);
    scene.add(herd.root);
    const rows = (from: number): GlCall[] => opsFrom(calls, from, 'texSubImage2D').filter((c) => c.args[4] === JOINT_LEN * 3 && c.args[5] === 8);
    let from = calls.length;
    renderer.render(scene, camera);
    expect(rows(from)).toHaveLength(1);
    expect(opsFrom(calls, from, 'texStorage2D').filter((c) => c.args[3] === JOINT_LEN * 3 && c.args[4] === 8)).toHaveLength(1); // allocated at its first upload
    expect(rows(from)[0].args[8]).toBe(herd.joints.image.data); // the herd's own floats, whole
    for (let f = 0; f < 5; f++) {
      w.step(1 / 60);
      from = calls.length;
      renderer.render(scene, camera); // the shadow pass and the colour pass both bind it: one upload between them
      expect(rows(from), `frame ${f}`).toHaveLength(1);
      expect(opsFrom(calls, from, 'texStorage2D').filter((c) => c.args[3] === JOINT_LEN * 3)).toEqual([]);
    }
    expect(herd.joints.updateRanges).toEqual([]);
    for (const f of w.figures) (f as { shown: boolean }).shown = false;
    for (let f = 0; f < 3; f++) {
      from = calls.length;
      renderer.render(scene, camera);
      expect(herd.count).toBe(0);
      expect(rows(from), `count 0, frame ${f}`).toEqual([]);
    }
    herd.root.removeFromParent();
    herd.dispose();
  });
});
