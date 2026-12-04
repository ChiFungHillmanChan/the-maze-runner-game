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
 * Samplers the core's and the halo's programs report ahead of uJoints. night() gives the session's core and halo each
 * one, { value: null } (three binds its empty texture): this file's alone, as vitest gives each file its own modules.
 */
const PADS = ['uPad0', 'uPad1', 'uPad2', 'uPad3'] as const;
/** The samplers the rag's program reports ahead of uJoints: five of three's standard ones (all null on it), so it reads unit 5. */
const RAG_AHEAD = ['map', 'normalMap', 'roughnessMap', 'aoMap', 'emissiveMap'];

type Shader = { src?: string };
type Program = { shaders?: Shader[]; samplers?: string[]; at?: Map<string, object> };

/** What one instanced draw read: its program, the unit its uJoints names (its uniform1i), and the 2D texture on that unit. */
interface Read { readonly program: Program; readonly unit: number | undefined; readonly bound: unknown }

/**
 * A night as the game draws one: PCF shadows from a casting moon, FogExp2, three pool lights, and a camera.
 *
 * Its fake GL reports uJoints active in each program whose shaders declare it (a sampler2D: three's WebGLUniforms binds
 * its texture at the material's first draw a render), after other samplers so that each of the six programs reads it
 * from its own unit, as on a GPU (the stone's sits after its maps): the depth's first (unit 0), the stone's and the root's
 * after one and two of their maps (1, 2), the core's after three pads (3), the halo's after four (4), the rag's after five (5). It keeps what a
 * real context keeps (the program in use, each program's uniform1i by location, the 2D texture on each unit) and
 * records, at each instanced draw, the texture on the unit the program's uJoints names: `reads`.
 */
function night(): { renderer: THREE.WebGLRenderer; calls: GlCall[]; scene: THREE.Scene; camera: THREE.PerspectiveCamera; reads: Read[] } {
  const { renderer, calls, methods } = threeOnFakeGlCalls(), gl = renderer.getContext();
  const m = huskMaterials();
  for (const x of [m.core, m.halo]) for (const p of PADS) x.uniforms[p] ??= { value: null };
  methods.shaderSource = (shader, src) => { (shader as Shader).src = src as string; return undefined; };
  methods.attachShader = (program, shader) => { ((program as Program).shaders ??= []).push(shader as Shader); return undefined; };
  let standards = 0;
  const samplersOf = (program: unknown): string[] => {
    const p = program as Program;
    if (p.samplers) return p.samplers;
    const src = (p.shaders ?? []).map((s) => s.src ?? '').join('\n');
    if (!/uniform\s+(?:highp\s+)?sampler2D\s+uJoints\s*;/.test(src)) return (p.samplers = []);
    const ahead = /#define DEPTH_PACKING\b/.test(src) ? []
      : /#define USE_INSTANCING_COLOR\b/.test(src) ? RAG_AHEAD // the rag (stage 4): the one Husk program tinted by instance colour
      : /#define STANDARD\b/.test(src) ? ['map', 'normalMap'].slice(0, 1 + (standards++ % 2)) // the stone and the root, linked in pairs (a scene's lights make its own)
      : /uniform\s+float\s+uSize\s*;/.test(src) ? PADS.slice(0, 4) : PADS.slice(0, 3); // the halo, the core
    return (p.samplers = [...ahead, 'uJoints']);
  };
  methods.getProgramParameter = (program, pname) => (pname === gl.ACTIVE_UNIFORMS ? samplersOf(program).length : pname === gl.ACTIVE_ATTRIBUTES ? 0 : true);
  methods.getActiveUniform = (program, i) => ({ name: samplersOf(program)[i as number], type: SAMPLER_2D, size: 1 });
  methods.getUniformLocation = (program, name) => {
    const at = ((program as Program).at ??= new Map());
    if (!at.has(name as string)) at.set(name as string, { name }); // one location a (program, name), as a real context's
    return at.get(name as string);
  };
  let program: Program | null = null, active = 0;
  const ints = new Map<object, number>(), units: unknown[] = [], reads: Read[] = [];
  methods.useProgram = (p) => { program = p as Program; return undefined; };
  methods.uniform1i = (at, v) => { ints.set(at as object, v as number); return undefined; };
  methods.activeTexture = (unit) => { active = (unit as number) - gl.TEXTURE0; return undefined; };
  methods.bindTexture = (target, t) => { if (target === gl.TEXTURE_2D) units[active] = t; return undefined; };
  methods.drawElementsInstanced = methods.drawArraysInstanced = () => {
    const at = program?.at?.get('uJoints'), unit = at === undefined ? undefined : ints.get(at);
    reads.push({ program: program!, unit, bound: unit === undefined ? undefined : units[unit] });
    return undefined;
  };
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
  return { renderer, calls, scene, camera, reads };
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
  test('the same programs as before the joint texture, and the rag\'s: compile builds 5, the shadow warm the depth\'s (6; the base\'s 4 and 5 before stage 4\'s rag), and posed frames link none', () => {
    const { renderer, scene, camera } = night(), w = walkers(6), herd = new HuskHerd(8, () => w.figures);
    scene.add(herd.root);
    renderer.compile(scene, camera);
    const compiled = renderer.info.programs!.length;
    new ShadowWarm().warm(renderer, scene, camera);
    new MainWarm().warm(renderer, scene, camera, null);
    const warmed = renderer.info.programs!.length;
    expect([compiled, warmed]).toEqual([5, 6]); // eea02c2's, measured on the base with the same night: 4, then 5; the rag's one more, never a depth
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

  test('5 colour draws (the rag\'s since stage 4) and 2 shadow draws for the whole herd, each one instanced draw of the count', () => {
    const { renderer, calls, scene, camera } = night(), w = walkers(5), herd = new HuskHerd(8, () => w.figures);
    scene.add(herd.root);
    renderer.render(scene, camera); // the first: programs and uploads
    const from = calls.length;
    renderer.render(scene, camera);
    const draws = calls.slice(from).filter((c) => /^draw(Arrays|Elements)Instanced$/.test(c.op));
    expect(draws).toHaveLength(7); // stone and root into the moon's map, then stone, root, core, halo and rag
    for (const d of draws) expect(d.args.at(-1)).toBe(5);
    expect(calls.slice(from).filter((c) => /^draw(Arrays|Elements)$/.test(c.op))).toEqual([]); // nothing of the herd's drawn uninstanced
    herd.root.removeFromParent();
    herd.dispose();
  });

  test('two herds rendered alternately, each in its scene, share the materials\' one uJoints: at every draw, the unit its program\'s uJoints names holds that render\'s herd\'s texture (three uploads a material\'s uniforms at its first draw a render)', () => {
    const a = night(), renderer = a.renderer, calls = a.calls, reads = a.reads;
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
        const from = calls.length, r0 = reads.length;
        renderer.render(scene, camera);
        expect(m.joints.value, `round ${round}`).toBe(own.joints);
        expect(glOf(renderer, own.joints), `round ${round}`).toBeDefined();
        const named = (t: unknown): string =>
          t === undefined ? 'nothing' : t === glOf(renderer, ha.joints) ? 'A\'s joints' : t === glOf(renderer, hb.joints) ? 'B\'s joints' : 'another texture';
        const draws = calls.slice(from).filter((c) => /^draw(Arrays|Elements)Instanced$/.test(c.op));
        expect(draws.map((d) => d.args.at(-1)), `round ${round}`).toEqual([n, n, n, n, n, n, n]);
        // Each draw, as the GPU would sample it: the depth's two into the moon's map, then the stone, root, core, halo and rag.
        const read = reads.slice(r0);
        expect(read, `round ${round}`).toHaveLength(7);
        read.forEach((d, k) => {
          const which = `round ${round}, ${own === ha ? 'A' : 'B'}'s draw ${k} (uJoints on unit ${d.unit})`;
          expect(d.unit, which).toBeDefined();
          expect(named(d.bound), which).toBe(named(glOf(renderer, own.joints))); // its own: never the other's, nor a map
          expect(named(d.bound), which).not.toBe(named(glOf(renderer, other.joints)));
        });
        // Six programs, six units: no draw reads a unit an earlier draw of another program bound this render.
        expect([...new Set(read.map((d) => d.program))].map((p) => read.find((d) => d.program === p)!.unit).sort(), `round ${round}`).toEqual([0, 1, 2, 3, 4, 5]);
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
