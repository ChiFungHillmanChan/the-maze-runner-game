import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { GLOW_GREEN, type GlowFigure } from '../../../src/core/glow';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { acesFilmic, acesFilmicInverse, srgbEncode } from '../../../src/render/gfx/tone';
import { DISPLAY_HELD_GLSL } from '../../../src/render/gfx/unlit';
import { GLOW_ALPHA, GLOW_HELD_LINE, GLOW_KEY, GLOW_NAME, GLOW_ORDER, HuskGlowLayer, ROOT_GLOW, glowPlace, rootGlow } from '../../../src/render/husk/glowLayer';
import { ivyMaterial } from '../../../src/render/maze/farIvy';
import { fixtureLayout } from '../../../src/render/maze/pure/layout';
import { layoutTexture } from '../../../src/render/maze/stone';
import { drawCost } from '../drawCost';

// The glow drawn (stage 4 Task 5, spec 7.2): every Husk's body in flat green through the walls, at its real size and place,
// in one instanced draw that costs nothing while the glow is off; and the roots' green pulse on the ivy's emissive.

const EYE = { x: 0, y: 1.7, z: 0 };
const fig = (x: number, z: number, heading = 0, size = 1): GlowFigure => ({ x, z, heading, size });
const figures = (n: number): GlowFigure[] => Array.from({ length: n }, (_, i) => fig(i * 3 - 30, (i % 5) * 7 - 14, i * 0.3, 0.95 + (i % 3) * 0.035));

describe('where a figure is drawn', () => {
  test('near: at its feet, its size, turned −heading about y', () => {
    const m = glowPlace({ x: 3, z: -4, heading: 0.5, size: 1.04 }, EYE, new THREE.Matrix4());
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    expect(p.x).toBeCloseTo(3, 9); expect(p.y).toBeCloseTo(0, 9); expect(p.z).toBeCloseTo(-4, 9);
    for (const v of [s.x, s.y, s.z]) expect(v).toBeCloseTo(1.04, 9);
    expect(q.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.5))).toBeLessThan(1e-7);
  });

  test('to scale (spec 7.2): a far figure lands on the same pixels as its real body, and inside the far plane', () => {
    const f = fig(100, 0), real = new THREE.Vector3(100, 0, 0);
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 35);
    cam.position.set(EYE.x, EYE.y, EYE.z); cam.lookAt(100, 1.3, 0); cam.updateMatrixWorld();
    const m = glowPlace(f, EYE, new THREE.Matrix4()), eye = new THREE.Vector3(EYE.x, EYE.y, EYE.z);
    for (const local of [[0, 0, 0], [0, 2.6, 0], [0.3, 1.3, 0.3]]) {
      const a = new THREE.Vector3(...local).add(real), b = new THREE.Vector3(...local).applyMatrix4(m);
      expect(b.distanceTo(eye)).toBeLessThan(25);
      const pa = a.clone().project(cam), pb = b.clone().project(cam);
      expect(Math.abs(pa.x - pb.x)).toBeLessThan(1e-6); expect(Math.abs(pa.y - pb.y)).toBeLessThan(1e-6);
    }
  });

  test('writes into the matrix it is given, and returns it', () => {
    const out = new THREE.Matrix4();
    expect(glowPlace(fig(1, 1), EYE, out)).toBe(out);
  });
});

describe('the layer', () => {
  test('built hidden, drawing nothing: named, frustum culling off, no shadow, after the halo', () => {
    const l = new HuskGlowLayer(22);
    expect(l.root.name).toBe(GLOW_NAME);
    expect(l.mesh.visible).toBe(false); expect(l.mesh.count).toBe(0);
    expect(l.mesh.frustumCulled).toBe(false); expect(l.mesh.castShadow).toBe(false); expect(l.mesh.receiveShadow).toBe(false);
    expect(l.mesh.renderOrder).toBe(GLOW_ORDER);
    expect(drawCost(l.root)).toEqual({ draws: 0, casting: 0, triangles: 0 });
  });

  test('set shows the figures at GLOW_ALPHA × level, hides at 0, and holds no more than its capacity', () => {
    const l = new HuskGlowLayer(22), mat = l.mesh.material as THREE.MeshBasicMaterial;
    l.set(0.5, figures(3), EYE);
    expect(l.mesh.visible).toBe(true); expect(l.mesh.count).toBe(3); expect(mat.opacity).toBeCloseTo(0.275, 12);
    l.set(0, figures(3), EYE);
    expect(l.mesh.visible).toBe(false); expect(l.mesh.count).toBe(0);
    l.set(1, figures(30), EYE);
    expect(l.mesh.count).toBe(22); expect(mat.opacity).toBe(GLOW_ALPHA);
  });

  test('each instance is its figure\'s glowPlace', () => {
    const l = new HuskGlowLayer(22), fs = figures(5), a = new THREE.Matrix4(), b = new THREE.Matrix4();
    l.set(1, fs, EYE);
    fs.forEach((f, i) => { l.mesh.getMatrixAt(i, a); glowPlace(f, EYE, b); expect(a.elements.map((v, j) => Math.abs(v - b.elements[j]) < 1e-5)).not.toContain(false); });
  });

  test('the ledger (Review Focus 2): one draw of 6,738 triangles a Husk, none casting, no light; none at all while off', () => {
    const l = new HuskGlowLayer(22);
    l.set(1, figures(20), EYE);
    expect(drawCost(l.root)).toEqual({ draws: 1, casting: 0, triangles: 6_738 * 20 });
    l.set(0, figures(20), EYE);
    expect(drawCost(l.root)).toEqual({ draws: 0, casting: 0, triangles: 0 });
    let lights = 0;
    l.root.traverse((o) => { if ((o as THREE.Light).isLight) lights++; });
    expect(lights).toBe(0);
    const m = l.mesh.material as THREE.MeshBasicMaterial;
    expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect([m.depthTest, m.depthWrite, m.fog, m.toneMapped, m.transparent]).toEqual([false, false, false, false, true]);
  });

  test('set changes no program and allocates no matrix: the material\'s version and the instance array stay', () => {
    const l = new HuskGlowLayer(22), m = l.mesh.material as THREE.Material, v = m.version, arr = l.mesh.instanceMatrix.array;
    for (let i = 0; i < 10; i++) l.set(i % 3 === 0 ? 0 : 0.3 * i, figures(20), EYE);
    expect(m.version).toBe(v); expect(l.mesh.instanceMatrix.array).toBe(arr);
  });
});

// RN-8: the green is the same on every preset. Low draws to the canvas, where the material's colour is the picture's; Medium
// and up draw into the scene target, which is tone-mapped whole afterwards, so there the layer hands over the scene colour
// that the tone mapping shows as its green.
describe('the green on every preset (RN-8)', () => {
  /** GLOW_GREEN's display channels, 0..1. */
  const GREEN = [(GLOW_GREEN >> 16) & 255, (GLOW_GREEN >> 8) & 255, GLOW_GREEN & 255].map((v) => v / 255);
  /** The layer's material after set(level): its colour as the shader has it (linear) and its opacity. */
  const at = (level: number) => {
    const l = new HuskGlowLayer(22), m = l.mesh.material as THREE.MeshBasicMaterial;
    l.set(level, figures(3), EYE);
    return { m, linear: [m.color.r, m.color.g, m.color.b] };
  };
  /** three's basic fragment shader as the layer's material compiles it. */
  const compiled = (): string => {
    const m = new HuskGlowLayer(22).mesh.material as THREE.MeshBasicMaterial;
    const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: THREE.ShaderLib.basic.vertexShader, uniforms: {} };
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    return shader.fragmentShader;
  };

  test('on the canvas (Low) the green is GLOW_GREEN at GLOW_ALPHA × level, mixed over the picture as before', () => {
    for (const level of [0.2, 0.6, 1]) {
      const { m, linear } = at(level), a = GLOW_ALPHA * level;
      // What the canvas shows of the layer alone: the colour, encoded. It carries the level, so the blend adds it whole …
      linear.forEach((v, i) => expect(srgbEncode(v)).toBeCloseTo(a * GREEN[i], 4));
      expect([m.blending, m.blendSrc, m.blendDst]).toEqual([THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor]);
      // … and what is behind keeps 1 − a of its own, as it did.
      expect(m.opacity).toBeCloseTo(a, 12);
    }
  });

  test('in the scene target (Medium and up) the colour is held: the tone mapping gives that same green back', () => {
    const f = compiled();
    expect(f).toContain(DISPLAY_HELD_GLSL);
    expect(f.split(GLOW_HELD_LINE).length - 1).toBe(1);
    expect(f.indexOf(GLOW_HELD_LINE)).toBeGreaterThan(f.indexOf('#include <opaque_fragment>'));
    expect(f.indexOf(GLOW_HELD_LINE)).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
    // The green can be held at every level and every exposure of the sky: the inverse and the tone mapping meet.
    for (const level of [0.2, 0.6, 1]) {
      for (const exposure of [0.48, 0.97, 1.35]) {
        const { linear } = at(level), held = acesFilmicInverse(linear, exposure, [0, 0, 0]);
        const shown = acesFilmic(held, exposure, [0, 0, 0]);
        shown.forEach((v, i) => expect(srgbEncode(v)).toBeCloseTo(GLOW_ALPHA * level * GREEN[i], 3));
      }
    }
  });

  test('over a wall the two routes stay close: the same over black, within a tenth over a night\'s lit wall (they were a quarter apart)', () => {
    const exposure = 0.97, { m, linear } = at(1), a = m.opacity; // the night's exposure, the glow at its full
    const held = acesFilmicInverse(linear, exposure, [0, 0, 0]);
    /** The widest channel gap between Low and Medium over a wall of scene colour `wall`, the layer as it is and as it was. */
    const gap = (wall: number): { now: number; was: number } => {
      const behind = [wall, wall, wall * 1.2], shownBehind = acesFilmic(behind, exposure, [0, 0, 0]);
      const low = GREEN.map((g, i) => a * g + (1 - a) * srgbEncode(shownBehind[i])); // the canvas blends what it shows
      const now = acesFilmic(held.map((v, i) => v + (1 - a) * behind[i]), exposure, [0, 0, 0]).map(srgbEncode);
      const green = new THREE.Color(GLOW_GREEN); // as it was: the scene's own green at this opacity, tone-mapped with the wall
      const was = acesFilmic([green.r, green.g, green.b].map((v, i) => a * v + (1 - a) * behind[i]), exposure, [0, 0, 0]).map(srgbEncode);
      const widest = (shown: number[]): number => Math.max(...shown.map((v, i) => Math.abs(v - low[i])));
      return { now: widest(now), was: widest(was) };
    };
    expect(gap(0).now).toBeLessThan(1e-3);
    expect(gap(0).was).toBeGreaterThan(0.2);
    for (const wall of [0.005, 0.02, 0.05, 0.1]) { // up to a wall the night shows at a third of white
      const g = gap(wall);
      expect(g.now).toBeLessThan(0.1);
      expect(g.now).toBeLessThan(g.was);
    }
  });

  test('never raising Low\'s cost: the hold is only where the output is linear, and the material still tone-maps nothing', () => {
    // The canvas's output is encoded, so this test is a constant false there and the compiler drops the hold (fogFirst's test).
    expect(GLOW_HELD_LINE.startsWith('if ( linearToOutputTexel( vec4( 0.5 ) ).r == 0.5 ) ')).toBe(true);
    const m = new HuskGlowLayer(22).mesh.material as THREE.MeshBasicMaterial;
    expect(m.toneMapped).toBe(false);
    expect(m.customProgramCacheKey()).toBe(GLOW_KEY);
  });

  test('held at its build: one shared patch, and no program is rebuilt once a run has compiled', () => {
    const a = new HuskGlowLayer(22).mesh.material as THREE.Material, b = new HuskGlowLayer(4).mesh.material as THREE.Material;
    expect(a.onBeforeCompile).toBe(b.onBeforeCompile);
    expect(a.onBeforeCompile).not.toBe(new THREE.MeshBasicMaterial().onBeforeCompile);
    expect(a.version).toBe(new THREE.MeshBasicMaterial().version);
  });
});

describe('the roots', () => {
  test('rootGlow writes the ivy\'s shared emissive: green, ROOT_GLOW at a full pulse, 0 at level 0, no program rebuilt', () => {
    const mat = new THREE.MeshStandardMaterial(), a = new THREE.Mesh(new THREE.PlaneGeometry(), mat), b = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
    const v = mat.version;
    rootGlow([a, b], 1, 0.5);
    expect(mat.emissive.getHex()).toBe(GLOW_GREEN); expect(mat.emissiveIntensity).toBeCloseTo(ROOT_GLOW, 12);
    rootGlow([a, b], 0, 3);
    expect(mat.emissiveIntensity).toBe(0);
    expect(mat.version).toBe(v);
  });

  test('the roots can glow at all: the curtain\'s compiled fragment shader keeps the emissive in its outgoing light', () => {
    const m = ivyMaterial(new Surfaces('high', null), layoutTexture(fixtureLayout().layout));
    const s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(s as never, null as never);
    expect(s.fragmentShader).toContain('vec3 totalEmissiveRadiance = emissive;');
    expect(s.fragmentShader).toMatch(/outgoingLight\s*=[^;]*totalEmissiveRadiance/);
  });
});
