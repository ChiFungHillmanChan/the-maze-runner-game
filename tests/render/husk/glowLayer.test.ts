import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { GLOW_GREEN, type GlowFigure } from '../../../src/core/glow';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { GLOW_ALPHA, GLOW_NAME, GLOW_ORDER, HuskGlowLayer, ROOT_GLOW, glowPlace, rootGlow } from '../../../src/render/husk/glowLayer';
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
    expect(m.color.getHex()).toBe(GLOW_GREEN);
  });

  test('set changes no program and allocates no matrix: the material\'s version and the instance array stay', () => {
    const l = new HuskGlowLayer(22), m = l.mesh.material as THREE.Material, v = m.version, arr = l.mesh.instanceMatrix.array;
    for (let i = 0; i < 10; i++) l.set(i % 3 === 0 ? 0 : 0.3 * i, figures(20), EYE);
    expect(m.version).toBe(v); expect(l.mesh.instanceMatrix.array).toBe(arr);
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
