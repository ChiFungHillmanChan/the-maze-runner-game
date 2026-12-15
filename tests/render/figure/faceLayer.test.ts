import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { PROBE_GLSL } from '../../../src/render/figure/probe';
import { afterEach, expect, test, vi } from 'vitest';
import { KIT_PATH } from '../../../scripts/bakeKit';
import { CAST } from '../../../src/people/cast';
import { faceProfile } from '../../../src/render/figure/features';
import { BODY_IDS, type BodyId, type Palette } from '../../../src/people/bodies';
import { applyProportions, makePerson, prepareBody, proportionBones, type BodyTemplate } from '../../../src/render/characters';
import { ROLE_INDEX, ROLE_LOOK, SKIN_LIGHT, TERMINATOR_K, bodyMaterial } from '../../../src/render/figure/bodyMaterial';
import { FACE_KIND, faceFit, faceGeometry } from '../../../src/render/figure/faceGeometry';
import {
  BROW_TONE, COMPLEXION, EYE_GLINT, FACE_KIND_LOOK, FACE_PROGRAM, FaceLayer, LASH_FADE, LID_LIFT, PUPIL_SINK, SCREEN_DOOR, faceAnchor, faceLook,
} from '../../../src/render/figure/faceLayer';
import { TERMINATOR_PARS, TERM_K } from '../../../src/render/figure/terminator';
import { decodeKit } from '../../../src/render/kitFile';
import { CANYON } from '../../../src/render/maze/stone';
import { layeredStub } from './layeredStub';
import { drawCost } from '../drawCost';
import { skinnedMeshes, synthBody } from '../synthBody';

// The face layer: every face one instance of one InstancedMesh, on its person's Head bone, with its own look, blink and
// fade (ruling F7, F-14).

const PALETTE: Palette = { skin: 0xc68c64, hair: 0x3a2412, shirt: 0x5a7a4a, trousers: 0x40444c, accent: 0x7a5030 };
const OTHER: Palette = { skin: 0x6b4128, hair: 0x9a9a94, shirt: 0xd9d2c4, trousers: 0x2e2e30, accent: 0x7a3a34 };
const look = faceLook(PALETTE, 0x4a6878);
const head = new THREE.Matrix4().compose(new THREE.Vector3(1, 1.6, -3), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.7, -0.05)), new THREE.Vector3(1, 1, 1).multiplyScalar(0.4));
const anchor = new THREE.Matrix4().compose(new THREE.Vector3(0, -0.9, 0.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0, 0)), new THREE.Vector3(1, 1, 1).multiplyScalar(0.95));

let bodies: ReadonlyMap<BodyId, BodyTemplate> | null = null;
/** The committed kit's bodies (src/render/baked/kit.bin), decoded once for the file. */
function kitBodies(): ReadonlyMap<BodyId, BodyTemplate> {
  if (!bodies) {
    const b = readFileSync(new URL(`../../../${KIT_PATH}`, import.meta.url));
    bodies = decodeKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, BODY_IDS).bodies;
  }
  return bodies;
}

const attr = (layer: FaceLayer, name: string) => layer.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
const INSTANCED = ['aSkin', 'aHair', 'aIris', 'aBlinkFade', 'aProbe', 'aExpression'] as const;

/** What three's onBeforeCompile is handed for a MeshPhysicalMaterial: its shaders as written, and its uniforms. */
function physicalShader(): THREE.WebGLProgramParametersWithUniforms {
  const lib = THREE.ShaderLib.physical;
  return {
    vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms),
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
}
const compiled = (m: THREE.Material) => {
  const s = physicalShader();
  m.onBeforeCompile(s, {} as THREE.WebGLRenderer);
  return s;
};

test('daylight bouncing onto skin follows the same sky and room weight for body and face', () => {
  const face = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  const body = compiled(bodyMaterial(kitBodies().get('OldClassy_Male')!, layeredStub()));
  for (const s of [face, body]) {
    expect(s.fragmentShader).toContain(PROBE_GLSL + SKIN_LIGHT);
    expect(s.fragmentShader).toContain('0.14 * skinMask');
    expect(s.fragmentShader).toContain('skinDay = skinMask * openDay');
    expect(s.fragmentShader).toContain('nightSkin = skinMask * ( 1.0 - uFigureDay ) * ( 1.0 - personLight.a ) * fillAmount');
    expect(s.fragmentShader).toMatch(/indirectSpecular \+= nightSkin .*\* irradiance/);
    expect(s.uniforms.uFigureDay).toBe(CANYON.uDaylight);
    expect(s.fragmentShader).toContain('uniform float uFigureDay;');
    expect(s.fragmentShader).toContain('uFigureDay * (1.0 - personLight.a)');
    expect(s.fragmentShader.indexOf('float openDay =')).toBeGreaterThan(s.fragmentShader.indexOf('#include <aomap_fragment>'));
  }
});

test('indirect light on both materials uses world up and keeps the yard out of a fully weighted room', () => {
  expect(PROBE_GLSL).toContain('dot( normal, viewMatrix[1].xyz )');
  expect(PROBE_GLSL).toContain('0.74 + 0.26 * figureUp');
  expect(PROBE_GLSL).toContain('openDay * fillAmount * yardFill');
  expect(PROBE_GLSL).not.toContain('normal.y');
  for (const pitch of [-Math.PI / 3, 0, Math.PI / 3]) {
    const view = new THREE.Matrix4().makeRotationX(pitch);
    const up = new THREE.Vector3().setFromMatrixColumn(view, 1);
    for (const y of [-1, -0.5, 0, 0.5, 1]) {
      const n = new THREE.Vector3(0, y, Math.sqrt(1 - y * y)).transformDirection(view);
      expect(n.dot(up)).toBeCloseTo(y, 10);
    }
  }
});

test('only the ear folds use negative pigment for transmission, clear of the cheek and the ear canal', () => {
  expect(COMPLEXION.vertex).toContain('smoothstep( 0.43, 0.51, abs( position.x ) ) * smoothstep( 0.26, 0.81, dot( fold, fold ) )');
  expect(COMPLEXION.fragment).toContain('skinMask * max( -vComplexion.z, 0.0 )');
  expect(SKIN_LIGHT).toContain('skinDay * thinSkin * back');
  expect(SKIN_LIGHT).toMatch(/directDiffuse \+= through .*\* directLight\.color/);
  expect(SKIN_LIGHT).not.toMatch(/emissive|sampler|texture\(/);
  const g = faceGeometry(), p = g.getAttribute('position'), kind = g.getAttribute('faceKind');
  const outer = [0, 0], canal = [0, 0];
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    if (kind.getX(i) !== FACE_KIND.skin) continue;
    const x = Math.abs(p.getX(i)), side = p.getX(i) < 0 ? 0 : 1;
    const y = (p.getY(i) - 2.437) * 7.75, z = (p.getZ(i) - 0.074) * 10.99 + 0.24 * y;
    const transmission = smooth(x, 0.43, 0.51) * smooth(y ** 2 + z ** 2, 0.26, 0.81);
    if (p.getZ(i) > 0.22) expect(transmission).toBe(0);
    if (x > 0.49 && y ** 2 + z ** 2 < 0.13 && transmission === 0) canal[side]++;
    if (transmission > 0.9) outer[side]++;
  }
  expect(Math.min(...outer)).toBeGreaterThan(8);
  expect(Math.min(...canal)).toBeGreaterThan(8);
});

test('the wet eye shares a filtered sky reflection across the pupil rim and takes its indoor light from the room', () => {
  const { fragmentShader: f } = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  expect(f).toContain(`faceKindAt == ${FACE_KIND.pupil} || faceKindAt == ${FACE_KIND.iris}`);
  expect(EYE_GLINT).not.toContain(`if ( faceKindAt == ${FACE_KIND.pupil} )`);
  expect(EYE_GLINT).toContain('reflect( -geometryViewDir, normal )');
  expect(EYE_GLINT).toContain('dot( ray, viewMatrix[1].xyz )');
  expect(EYE_GLINT).toMatch(/dot\( ray, .*viewMatrix\[0\].*viewMatrix\[2\]/);
  expect(EYE_GLINT).not.toContain('normal.y');
  expect(EYE_GLINT).toContain('smoothstep( 0.10, 0.4, footprint )');
  expect(COMPLEXION.fragment).toContain('0.28 * crescent - 0.36 * rim');
  expect(COMPLEXION.fragment).toContain('0.6, -eye.y');
  expect(EYE_GLINT).toContain('glint * personLight.rgb * personLight.a');
  expect(EYE_GLINT).not.toMatch(/sampler|texture\(/);
  expect(f).toContain('openDay * glint * irradiance');
  expect(f.indexOf('openDay * glint * irradiance')).toBeGreaterThan(f.indexOf(PROBE_GLSL));
});

test('the tear film follows the lower socket through a glance, while the iris fibres follow the eye', () => {
  const { vertexShader: v } = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  const wet = `faceKindAt <= ${FACE_KIND.pupil}`;
  expect([FACE_KIND.white, FACE_KIND.iris, FACE_KIND.pupil]).toEqual([0, 1, 2]);
  expect(v).toContain(wet);
  expect(v.indexOf(wet)).toBeGreaterThan(v.indexOf('transformed.xy += aExpression.xy'));
  expect(v).toContain('abs( transformed.x ) - 0.16');
  expect(v).toContain('position.xy - centre, transformed.y - sill');
  expect(EYE_GLINT).toContain(wet);
  expect(EYE_GLINT).toContain('abs( vComplexion.z - 0.04 )');
  expect(EYE_GLINT).toContain('1.0 - smoothstep( 0.04, 0.14, footprint )');
  // The curve in the vertex shader must still match both sockets' lower
  // rim. Exclude the two end points where the upper lid meets it.
  const g = faceGeometry(), pos = g.getAttribute('position'), kind = g.getAttribute('faceKind');
  const counts = [0, 0];
  for (let i = 0; i < pos.count; i++) {
    if (kind.getX(i) !== FACE_KIND.skin || pos.getZ(i) < 0.47) continue;
    const x = pos.getX(i), outer = (Math.abs(x) - 0.16) / 0.075;
    if (Math.abs(outer) > 0.99) continue;
    const arch = (0.031 + 0.005 * outer) * (1 - 0.49 * outer ** 2);
    const sill = 2.55 + 0.006 * outer - 0.002 * outer ** 2 - arch * Math.sqrt(1 - outer ** 2);
    if (Math.abs(pos.getY(i) - sill) < 1e-6) counts[x < 0 ? 0 : 1]++;
  }
  expect(counts).toEqual([11, 11]);
});

test('the resting lashes fade only on the socket, leaving the closing lid free to cover the iris', () => {
  const { vertexShader: v } = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  expect(v).toContain(LASH_FADE);
  expect(LASH_FADE).toContain(`faceKindAt == ${FACE_KIND.skin} && faceDetail.w > 0.0`);
  expect(LASH_FADE).toContain('smoothstep( 0.0, 0.48, aBlinkFade.x )');
  expect(LASH_FADE).not.toContain('transformed');
});

test('pigment follows the bind pose and palette, fading off the cheeks and as spots become subpixel', () => {
  const { vertexShader: v, fragmentShader: f } = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  expect(v).toContain(COMPLEXION.vertex);
  expect(v).toContain('cheek = position.xy - vec2( 0.0, 2.44 )');
  expect(v).toContain('vec2( 0.24, 0.084 ), abs( cheek )'); // zero on the jaw, temples, ears and upper lid
  expect(v).toMatch(/pigmentOffset = .*aSkin.*aHair.*aIris/);
  expect(v).toContain('fract( pigmentOffset.x + pigmentOffset.y )');
  expect(v).toContain('cells + pigmentOffset, strength * patchFade.x * patchFade.y');
  // Only the tear film, in the wet parts of the eye, uses the posed position.
  const pigment = COMPLEXION.vertex.replace(/if \( faceKindAt <= 2 \) \{[^}]+\} else /, '');
  expect(pigment).not.toMatch(/transformed|instance|aBlinkFade|aExpression/);
  expect(f).toContain(COMPLEXION.pixel);
  expect(f.indexOf(COMPLEXION.pixel)).toBeLessThan(f.indexOf('discard;'));
  expect(f).toContain(COMPLEXION.fragment);
  expect(f.indexOf(COMPLEXION.fragment)).toBeLessThan(f.indexOf('#include <lights_physical_fragment>'));
  expect(COMPLEXION.fragment).toContain('1.0 - smoothstep( 0.15, 0.32, footprint )');
  expect(COMPLEXION.fragment).toContain('if ( skinMask * detail > 0.0 )');
  expect(COMPLEXION.fragment).toMatch(/diffuseColor.rgb \*= .*detail .*pigment/);
  expect(COMPLEXION.fragment).toMatch(/roughnessFactor \+= .*detail .*pigment/);
  expect(COMPLEXION.fragment).not.toMatch(/gl_FragCoord|sampler|texture|uniform/);
});

afterEach(() => vi.restoreAllMocks());

/** Whether vertex i of the face moves when the eyes shut: the upper lids' vertices. */
const lidMoves = (g: THREE.BufferGeometry, i: number) => {
  const p = g.getAttribute('position'), c = g.getAttribute('closed');
  return c.getX(i) !== p.getX(i) || c.getY(i) !== p.getY(i) || c.getZ(i) !== p.getZ(i);
};

/**
 * Where the vertex stage (VERTEX_BLINK) puts every vertex of the face at `blink`, in float32 as the GPU has it: mix
 * toward closed, a lid vertex LID_LIFT · blink out along its normal, a pupil `sink` · blink down the eye's axis (-z).
 */
function faceAt(blink: number, sink = PUPIL_SINK): Float32Array {
  const g = faceGeometry(), p = g.getAttribute('position'), c = g.getAttribute('closed'), n = g.getAttribute('normal');
  const kind = g.getAttribute('faceKind').array as Uint8Array, out = new Float32Array(3 * p.count);
  const b = Math.fround(blink), keep = Math.fround(1 - b);
  for (let i = 0; i < p.count; i++) {
    const lift = lidMoves(g, i) ? LID_LIFT * b : 0, down = kind[i] === FACE_KIND.pupil ? sink * b : 0;
    out[3 * i] = p.getX(i) * keep + c.getX(i) * b + n.getX(i) * lift;
    out[3 * i + 1] = p.getY(i) * keep + c.getY(i) * b + n.getY(i) * lift;
    out[3 * i + 2] = p.getZ(i) * keep + c.getZ(i) * b + n.getZ(i) * lift - down;
  }
  return out;
}

/**
 * Some of the face's triangles at one blink, for rays: each one's corners, kind and bounding sphere. A ray's hit is
 * `facing` when the triangle's front (its outward winding) is toward the viewer the ray's `toward` points to.
 */
class Triangles {
  readonly kinds: readonly number[];
  private readonly corners: readonly number[];
  private readonly at: Float32Array;
  private readonly sphere: Float32Array;
  constructor(corners: number[], kinds: number[]) {
    this.corners = corners;
    this.kinds = kinds;
    this.at = new Float32Array(3 * corners.length);
    this.sphere = new Float32Array(4 * kinds.length);
  }
  set(pos: Float32Array): this {
    const { at, sphere, corners } = this;
    for (let k = 0; k < corners.length; k++) at.set(pos.subarray(3 * corners[k], 3 * corners[k] + 3), 3 * k);
    for (let j = 0; j < this.kinds.length; j++) {
      const o = 9 * j;
      const cx = (at[o] + at[o + 3] + at[o + 6]) / 3, cy = (at[o + 1] + at[o + 4] + at[o + 7]) / 3, cz = (at[o + 2] + at[o + 5] + at[o + 8]) / 3;
      let r = 0;
      for (let q = 0; q < 9; q += 3) r = Math.max(r, Math.hypot(at[o + q] - cx, at[o + q + 1] - cy, at[o + q + 2] - cz));
      sphere.set([cx, cy, cz, r + 1e-6], 4 * j);
    }
    return this;
  }
  /** Each hit of the ray from `o` along unit `d` past 1e-6 on a triangle facing the viewer up `toward`: (distance, kind). */
  hits(o: readonly number[], d: readonly number[], toward: readonly number[], each: (t: number, kind: number) => void): void {
    const { at, sphere } = this;
    for (let j = 0; j < this.kinds.length; j++) {
      const s = 4 * j, wx = sphere[s] - o[0], wy = sphere[s + 1] - o[1], wz = sphere[s + 2] - o[2], r = sphere[s + 3];
      const along = wx * d[0] + wy * d[1] + wz * d[2];
      if (along < -r || wx * wx + wy * wy + wz * wz - along * along > r * r) continue;
      // Möller–Trumbore.
      const a = 9 * j;
      const e1x = at[a + 3] - at[a], e1y = at[a + 4] - at[a + 1], e1z = at[a + 5] - at[a + 2];
      const e2x = at[a + 6] - at[a], e2y = at[a + 7] - at[a + 1], e2z = at[a + 8] - at[a + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-16) continue;
      const sx = o[0] - at[a], sy = o[1] - at[a + 1], sz = o[2] - at[a + 2];
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t <= 1e-6) continue;
      // The winding's normal is e1 × e2; toward the viewer when it has a part along `toward`.
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      if (nx * toward[0] + ny * toward[1] + nz * toward[2] > 0) each(t, this.kinds[j]);
    }
  }
}

test('a layer draws nothing until a face is put, then every face in one draw that casts no shadow', () => {
  const layer = new FaceLayer(18), g = new THREE.Group().add(layer.mesh);
  expect(drawCost(g)).toEqual({ draws: 0, casting: 0, triangles: 0 });
  layer.begin(); for (let i = 0; i < 3; i++) layer.put(head, anchor, look, 0, 1); layer.end();
  expect(drawCost(g)).toEqual({ draws: 1, casting: 0, triangles: 3 * faceGeometry().index!.count / 3 });
  const m = layer.mesh;
  expect(m.name).toBe('faces');
  expect(m.frustumCulled).toBe(false);
  expect(m.castShadow).toBe(false);
  expect(m.receiveShadow).toBe(true);
  expect(m.instanceMatrix.count).toBe(18);
  layer.begin(); layer.end();
  expect(drawCost(g)).toEqual({ draws: 0, casting: 0, triangles: 0 });
});

test('a face is put where the head and the anchor say, with its look, blink and fade', () => {
  const layer = new FaceLayer(4), other = faceLook(OTHER, 0x2a1a10);
  layer.begin();
  layer.put(new THREE.Matrix4(), new THREE.Matrix4(), other, 0, 1);
  layer.put(head, anchor, look, 0.25, 0.75);
  const versions = [layer.mesh.instanceMatrix.version, ...INSTANCED.map((n) => attr(layer, n).version)];
  layer.end();
  // end marks every instance array for upload.
  expect([layer.mesh.instanceMatrix.version, ...INSTANCED.map((n) => attr(layer, n).version)]).toEqual(versions.map((v) => v + 1));
  expect(layer.mesh.count).toBe(2);
  const m = new THREE.Matrix4();
  layer.mesh.getMatrixAt(1, m);
  const want = head.clone().multiply(anchor);
  for (let k = 0; k < 16; k++) expect(m.elements[k], `element ${k}`).toBeCloseTo(want.elements[k], 6);
  layer.mesh.getMatrixAt(0, m);
  expect(m.equals(new THREE.Matrix4())).toBe(true);
  const at = (name: string, i: number) => Array.from(attr(layer, name).array.slice(3 * i, 3 * i + 3));
  const rgb = (c: THREE.Color) => [c.r, c.g, c.b].map(Math.fround);
  expect(at('aSkin', 1)).toEqual(rgb(look.skin));
  expect(at('aHair', 1)).toEqual(rgb(look.hair));
  expect(at('aIris', 1)).toEqual(rgb(look.iris));
  expect(at('aIris', 0)).toEqual(rgb(other.iris));
  expect(Array.from(attr(layer, 'aBlinkFade').array.slice(0, 4))).toEqual([0, 1, 0.25, 0.75]);
  // A blink or a fade outside 0..1 is held to it.
  layer.begin(); layer.put(head, anchor, look, 1.5, 2); layer.put(head, anchor, look, -0.2, 0.5); layer.end();
  expect(Array.from(attr(layer, 'aBlinkFade').array.slice(0, 4))).toEqual([1, 1, 0, 0.5]);
});

test('a talk follows the eye in head space, stops at the lid, and never leaks into a reused instance', () => {
  const layer = new FaceLayer(2), id = new THREE.Matrix4();
  const target = { x: 5, y: 4, z: 2, opening: 0.85 };
  layer.begin();
  layer.put(id, id, look, 0, 1, undefined, target);
  layer.put(id, id, look, 1, 1, undefined, target);
  const motion = attr(layer, 'aExpression');
  expect(motion.getX(0)).toBeCloseTo(0.01, 6);
  expect(motion.getY(0)).toBeCloseTo(0.005, 6);
  expect(motion.getZ(0)).toBeCloseTo(0.85, 5);
  expect([motion.getX(1), motion.getY(1)]).toEqual([0, 0]);
  layer.begin();
  layer.put(new THREE.Matrix4().makeRotationY(Math.PI / 2), id, look, 0, 1, undefined, target);
  expect(motion.getX(0)).toBeLessThan(0);
  layer.begin();
  layer.put(id, id, look, 0, 1);
  expect([motion.getX(0), motion.getY(0), motion.getZ(0)]).toEqual([0, 0, 0]);
  const shader = compiled(layer.mesh.material as THREE.Material);
  expect(shader.vertexShader).toContain('faceDetail.w * aExpression.z');
  expect(shader.vertexShader).toContain('transformed.xy += aExpression.xy');
  expect(shader.vertexShader).toContain('faceColour * faceDetail.rgb');
});

test('the same body can carry distinct features, independent of dyes, speech, slot and gaze', () => {
  const layer = new FaceLayer(1), id = new THREE.Matrix4();
  const a = attr(layer, 'aExpression');
  const codes = new Set<number>();
  for (const { id: name } of CAST) {
    const code = faceProfile(name);
    codes.add(code);
    for (const divisor of [1, 8, 64, 512]) expect(Math.floor(code / divisor) % 8).toBeLessThanOrEqual(4);
    for (const palette of [PALETTE, OTHER]) {
      layer.begin();
      layer.put(id, id, faceLook(palette, 0x213323, name), 0, 1, undefined, { x: 0, z: 3, opening: 0.5 });
      expect(a.getW(0)).toBe(code);
      expect(a.getZ(0)).toBe(0.5);
    }
  }
  expect(codes.size).toBe(CAST.length);
  layer.begin();
  layer.put(id, id, look, 0, 1);
  expect(a.getW(0)).toBe(faceProfile('you'));
  expect(a.getZ(0)).toBe(0);
  const s = compiled(layer.mesh.material as THREE.Material);
  expect(s.vertexShader).toContain('aExpression.wwww / vec4( 1.0, 8.0, 64.0, 512.0 )');
  expect(s.vertexShader).toContain('faceDetail.b > 0.9');
  expect(s.fragmentShader).toContain('vFaceFade < 1.0 && vFaceFade < faceDoor(');
  layer.dispose();
});

test('a face faded out, or with a fade that is no number, takes no instance', () => {
  const layer = new FaceLayer(4);
  layer.begin();
  for (const fade of [0, -0.2, Number.NaN, -Infinity]) layer.put(head, anchor, look, 0, fade);
  expect(layer.mesh.count).toBe(0);
  const versions = [layer.mesh.instanceMatrix.version, ...INSTANCED.map((n) => attr(layer, n).version)];
  layer.end();
  expect([layer.mesh.instanceMatrix.version, ...INSTANCED.map((n) => attr(layer, n).version)]).toEqual(versions);
  layer.put(head, anchor, look, 0, 1e-3);
  expect(layer.mesh.count).toBe(1);
});

test('a layer with no face is hidden, from the start and every frame it has none; a face put shows it', () => {
  // Hidden, three's draw passes it by (no setProgram for an empty layer), and three's compile still builds its program.
  const layer = new FaceLayer(4), m = layer.mesh;
  expect([m.count, m.visible]).toEqual([0, false]);
  layer.begin(); layer.end();
  expect(m.visible).toBe(false);
  layer.begin(); layer.put(head, anchor, look, 0, 0); layer.end(); // faded out: no instance
  expect([m.count, m.visible]).toEqual([0, false]);
  layer.begin(); layer.put(head, anchor, look, 0, 1);
  expect([m.count, m.visible]).toEqual([1, true]);
  layer.end();
  expect(m.visible).toBe(true);
  layer.begin(); // a frame starts with none, so a layer left un-ended draws nothing stale
  expect([m.count, m.visible]).toEqual([0, false]);
  layer.end();
  expect(m.visible).toBe(false);
});

test('a look is the palette\'s skin and hair and the iris, in linear light', () => {
  const l = faceLook(PALETTE, 0x4a6878);
  expect(l.skin.getHex()).toBe(PALETTE.skin);
  expect(l.hair.getHex()).toBe(PALETTE.hair);
  expect(l.iris.getHex()).toBe(0x4a6878);
  const linear = (byte: number) => { const c = byte / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  expect(l.skin.r).toBeCloseTo(linear(0xc6), 6); // linear, not the sRGB byte
  expect(l.iris.b).toBeCloseTo(linear(0x78), 6);
});

test('past capacity a face is dropped, not grown into', () => {
  const layer = new FaceLayer(2);
  const arrays = [layer.mesh.instanceMatrix.array, ...INSTANCED.map((n) => attr(layer, n).array)];
  const lengths = arrays.map((a) => a.length);
  layer.begin();
  layer.put(head, anchor, look, 0, 1);
  layer.put(head, anchor, look, 0, 1);
  const before = arrays.map((a) => Array.from(a));
  layer.put(new THREE.Matrix4(), new THREE.Matrix4(), faceLook(OTHER, 0x2a1a10), 1, 0.5);
  layer.end();
  expect(layer.mesh.count).toBe(2);
  expect([layer.mesh.instanceMatrix.array, ...INSTANCED.map((n) => attr(layer, n).array)]).toEqual(arrays);
  expect(arrays.map((a) => a.length)).toEqual(lengths);
  expect(lengths).toEqual([32, 6, 6, 6, 4, 8, 8]);
  expect(arrays.map((a) => Array.from(a))).toEqual(before);
});

test('nothing is made per frame', () => {
  const layer = new FaceLayer(18);
  const mats = vi.spyOn(THREE.Matrix4.prototype, 'clone'), colours = vi.spyOn(THREE.Color.prototype, 'clone');
  const geometry = layer.mesh.geometry, attributes = { ...geometry.attributes }, matrix = layer.mesh.instanceMatrix;
  const arrays = [matrix.array, ...INSTANCED.map((n) => attr(layer, n).array)];
  for (let frame = 0; frame < 100; frame++) {
    layer.begin();
    for (let i = 0; i < 5; i++) layer.put(head, anchor, look, (frame % 7) / 6, (i + 1) / 5);
    layer.end();
  }
  expect(mats).not.toHaveBeenCalled();
  expect(colours).not.toHaveBeenCalled();
  expect(layer.mesh.geometry).toBe(geometry);
  expect(layer.mesh.instanceMatrix).toBe(matrix);
  for (const [name, a] of Object.entries(attributes)) expect(geometry.getAttribute(name), name).toBe(a);
  expect(Object.keys(geometry.attributes).sort()).toEqual(Object.keys(attributes).sort());
  expect([matrix.array, ...INSTANCED.map((n) => attr(layer, n).array)]).toEqual(arrays);
  for (let k = 0; k < arrays.length; k++) expect([matrix.array, ...INSTANCED.map((n) => attr(layer, n).array)][k]).toBe(arrays[k]);
});

test('each layer has its own geometry and per-face data on the shared face\'s attributes; two never write over each other', () => {
  const a = new FaceLayer(3), b = new FaceLayer(3), shared = faceGeometry();
  expect(a.mesh.geometry).not.toBe(b.mesh.geometry);
  expect(a.mesh.geometry).not.toBe(shared);
  for (const layer of [a, b]) {
    expect(layer.mesh.geometry.index).toBe(shared.index);
    for (const name of Object.keys(shared.attributes)) expect(layer.mesh.geometry.getAttribute(name), name).toBe(shared.getAttribute(name));
    expect(Object.keys(layer.mesh.geometry.attributes).sort()).toEqual([...Object.keys(shared.attributes), ...INSTANCED].sort());
    for (const name of INSTANCED) {
      const x = attr(layer, name);
      expect(x, name).toBeInstanceOf(THREE.InstancedBufferAttribute);
      expect(x.usage, name).toBe(THREE.DynamicDrawUsage);
      expect(x.itemSize, name).toBe(name === 'aBlinkFade' ? 2 : name === 'aProbe' || name === 'aExpression' ? 4 : 3);
      expect(x.array, name).toBeInstanceOf(Float32Array);
    }
    expect(layer.mesh.instanceMatrix.usage).toBe(THREE.DynamicDrawUsage);
  }
  for (const name of INSTANCED) expect(attr(a, name)).not.toBe(attr(b, name));
  a.begin(); a.put(head, anchor, look, 0, 1); a.end();
  b.begin(); b.put(anchor, head, faceLook(OTHER, 0x2a1a10), 1, 0.5); b.end();
  expect(Array.from(attr(a, 'aIris').array.slice(0, 3))).toEqual([look.iris.r, look.iris.g, look.iris.b].map(Math.fround));
  expect(Array.from(attr(a, 'aBlinkFade').array.slice(0, 2))).toEqual([0, 1]);
  expect(Array.from(attr(b, 'aBlinkFade').array.slice(0, 2))).toEqual([1, 0.5]);
});

test('disposing a layer frees its material, its instance data and its own geometry, never the shared face', () => {
  const layer = new FaceLayer(3), keep = new FaceLayer(3), shared = faceGeometry();
  const before = { ...shared.attributes }, index = shared.index;
  // The renderer frees what a geometry holds when it is disposed (WebGLGeometries), and an InstancedMesh's instance
  // matrix when the mesh is (WebGLObjects).
  const freed: { attributes: string[]; index: boolean }[] = [];
  const geo = layer.mesh.geometry;
  geo.addEventListener('dispose', () => freed.push({ attributes: Object.keys(geo.attributes).sort(), index: geo.index !== null }));
  let material = 0, mesh = 0, sharedFreed = 0;
  (layer.mesh.material as THREE.Material).addEventListener('dispose', () => material++);
  layer.mesh.addEventListener('dispose', () => mesh++);
  shared.addEventListener('dispose', () => sharedFreed++);
  keep.mesh.geometry.addEventListener('dispose', () => sharedFreed++);
  (keep.mesh.material as THREE.Material).addEventListener('dispose', () => sharedFreed++);
  layer.dispose();
  expect(freed).toEqual([{ attributes: [...INSTANCED].sort(), index: false }]);
  expect(material).toBe(1);
  expect(mesh).toBe(1);
  expect(sharedFreed).toBe(0);
  expect(shared.attributes).toEqual(before);
  expect(shared.index).toBe(index);
  for (const name of Object.keys(before)) expect(keep.mesh.geometry.getAttribute(name)).toBe(before[name]);
  expect(keep.mesh.geometry.index).toBe(index);
});

test('one program for any layer; nothing glows; opaque and depth-tested, front faces only', () => {
  const [a, b] = [new FaceLayer(2), new FaceLayer(5)].map((l) => l.mesh.material as THREE.MeshPhysicalMaterial);
  expect(a).not.toBe(b);
  for (const m of [a, b]) {
    expect(m).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(m.customProgramCacheKey()).toBe(FACE_PROGRAM);
    expect(m.emissive.getHex()).toBe(0x000000);
    expect(m.emissiveMap).toBeNull();
    expect(m.toneMapped).toBe(true);
    expect(m.fog).toBe(true);
    expect(m.transparent).toBe(false);
    expect(m.depthTest).toBe(true);
    expect(m.depthWrite).toBe(true);
    expect(m.side).toBe(THREE.FrontSide);
    expect(m.clearcoat).toBe(1); // USE_CLEARCOAT and USE_SHEEN, which the shader's looks write into
    expect(m.sheen).toBe(1);
    expect(m.vertexColors).toBe(false);
    expect(m.defines).toEqual(new THREE.MeshPhysicalMaterial().defines);
  }
  // Both compile to the very same shaders, with the anchors found.
  const [sa, sb] = [compiled(a), compiled(b)];
  expect(sa.vertexShader).toBe(sb.vertexShader);
  expect(sa.fragmentShader).toBe(sb.fragmentShader);
  const stock = physicalShader();
  expect(sa.vertexShader).not.toBe(stock.vertexShader);
  expect(sa.fragmentShader).not.toBe(stock.fragmentShader);
  for (const name of ['closed', 'faceKind', ...INSTANCED]) {
    // Profile codes can be odd integers above 2048. Keep the packed value exact.
    const type = name === 'aExpression' ? 'highp vec4' : '(float|vec2|vec3|vec4)';
    expect(sa.vertexShader, name).toMatch(new RegExp(`attribute ${type} ${name};`));
  }
  expect(sa.vertexShader).toContain('mix( position, closed, aBlinkFade.x )');
  expect(sa.fragmentShader).toContain('discard');
  // No flat varyings: the kind goes as a float and each stage rounds it.
  expect(sa.vertexShader).not.toMatch(/\bflat\b/);
  expect(sa.fragmentShader).not.toMatch(/\bflat\b/);
  expect(sa.vertexShader).toContain('clamp( int( faceKind + 0.5 ), 0, 5 )');
  expect(sa.fragmentShader).toContain('clamp( int( vFaceKind + 0.5 ), 0, 5 )');
  // One colour, the kind, fade, lighting sample and three complexion components, twelve floats.
  const varyings = (src: string, stockSrc: string) => {
    const had = new Set(stockSrc.split('\n'));
    return src.split('\n').filter((line) => /^\s*varying /.test(line) && !had.has(line)).map((line) => line.trim());
  };
  const handed = ['varying vec4 personLight;', 'varying vec3 vComplexion;', 'varying vec3 vFaceColour;', 'varying float vFaceKind;', 'varying float vFaceFade;'];
  expect(varyings(sa.vertexShader, stock.vertexShader)).toEqual(handed);
  expect(varyings(sa.fragmentShader, stock.fragmentShader)).toEqual(handed);
  // Nothing added glows: the emissive radiance is three's own, black.
  const stockLines = new Set(stock.fragmentShader.split('\n'));
  const added = sa.fragmentShader.split('\n').filter((line) => !stockLines.has(line));
  expect(added.length).toBeGreaterThan(20);
  expect(added.filter((line) => /emissive/i.test(line))).toEqual([]);
  // The hex colours reach the shader in linear light.
  expect((sa.uniforms.uFaceWhite.value as THREE.Color).equals(new THREE.Color(0xe6e0d6))).toBe(true);
  expect((sa.uniforms.uFacePupil.value as THREE.Color).equals(new THREE.Color(0x050403))).toBe(true);
  expect((sa.uniforms.uFaceLip.value as THREE.Color).equals(new THREE.Color(0x8a3a34))).toBe(true);
  // A shader without the anchors is an error, not a face drawn wrong.
  const bare = { vertexShader: 'void main() {}', fragmentShader: 'void main() {}', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  expect(() => a.onBeforeCompile(bare, {} as THREE.WebGLRenderer)).toThrow(/faceLayer/);
});

test('each kind\'s roughness and specular: the lids and nose as the body\'s skin, the brows as its hair', () => {
  const K = FACE_KIND, L = FACE_KIND_LOOK;
  expect(L.length).toBe(Object.keys(K).length);
  // The graphics session's table (I1): skin 0.55 × the painted skin layer's 0.5548; brow 1 × the hair layer's 0.5012.
  const table: [number, number | null, number][] = [
    [K.white, 0.25, 1], [K.iris, 0.3, 1], [K.pupil, 0.2, 1], [K.skin, 0.305, 0.45], [K.brow, 0.5, 0.7], [K.lip, 0.4, 1],
  ];
  for (const [k, rough, spec] of table) {
    expect(L[k].rough, `kind ${k} roughness`).toBeCloseTo(rough!, 2);
    expect(L[k].spec, `kind ${k} specular`).toBe(spec);
  }
  expect(L[K.skin].rough).toBeCloseTo(0.305, 3);
  // Derived, not copied: the body's role looks.
  const skin = ROLE_LOOK[ROLE_INDEX.skin], hair = ROLE_LOOK[ROLE_INDEX.hair];
  expect(L[K.skin].spec).toBe(skin.spec);
  expect(L[K.brow].spec).toBe(hair.spec);
  expect(L[K.skin].rough / skin.rough).toBeCloseTo(0.5548, 6);
  expect(L[K.brow].rough / hair.rough).toBeCloseTo(0.5012, 6);
  for (const [k, r] of [[K.skin, skin], [K.brow, hair]] as const) {
    expect([L[k].sheen, L[k].sheenRough, L[k].sheenMix, [...L[k].sheenTo]], `kind ${k} sheen`).toEqual([r.sheen, r.sheenRough, r.sheenMix, [...r.sheenTo]]);
    expect(L[k].coat, `kind ${k}`).toBe(0);
  }
  // The eye's wet parts have a clearcoat and no sheen; the lips a sheen of their own colour.
  for (const k of [K.white, K.iris, K.pupil]) expect([L[k].coat, L[k].sheen], `kind ${k}`).toEqual([1, 0]);
  expect([L[K.lip].sheen, L[K.lip].sheenMix, L[K.lip].sheenRough]).toEqual([0.3, 0, 1]);
  // A brow is the hair the body draws: the mockup's 0.8 times the painted hair layer's flat 244, in linear light.
  expect(BROW_TONE).toBeCloseTo(0.8 * ((244 / 255 + 0.055) / 1.055) ** 2.4, 6);
  expect(BROW_TONE).toBeCloseTo(0.72, 2);
  // The shader holds the table, and writes the specular after three's own lines.
  const s = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  const glsl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
  expect(s.fragmentShader).toContain(`const float FACE_SPEC[ 6 ] = float[ 6 ]( ${L.map((l) => glsl(l.spec)).join(', ')} );`);
  expect(s.fragmentShader).toContain(`const float FACE_ROUGH[ 6 ] = float[ 6 ]( ${L.map((l) => glsl(l.rough)).join(', ')} );`);
  const lights = s.fragmentShader.indexOf('#include <lights_physical_fragment>');
  const spec = ['material.specularColor = vec3( 0.04 * faceSpec );', 'material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );', 'material.specularF90 = faceSpec;'];
  let at = s.fragmentShader.indexOf('material.sheenRoughness = clamp( FACE_SHEEN_ROUGH[ faceKindAt ]');
  expect(at).toBeGreaterThan(lights);
  for (const line of spec) {
    const next = s.fragmentShader.indexOf(line, at);
    expect(next, line).toBeGreaterThan(at);
    at = next;
  }
  expect(s.vertexShader).toContain(`faceColour = aHair * ${BROW_TONE.toFixed(4)};`);
});

test('the screen door keeps a share of each 4 × 4 block equal to the fade, spread over it', () => {
  expect([...SCREEN_DOOR].sort((x, y) => x - y)).toEqual([...Array(16).keys()]);
  // A pixel is kept where fade >= (door + 0.5) / 16 (the shader discards below it).
  const kept = (fade: number) => SCREEN_DOOR.map((d) => fade >= (d + 0.5) / 16);
  for (let k = 0; k <= 16; k++) expect(kept(k / 16).filter(Boolean).length, `fade ${k}/16`).toBe(k);
  expect(kept(0).some(Boolean)).toBe(false);
  expect(kept(1).every(Boolean)).toBe(true);
  // A quarter keeps one pixel of every 2 × 2 corner; a half, two of every 2 × 2 and one of every row's pair of columns.
  const quarter = kept(0.25);
  for (const [x0, y0] of [[0, 0], [2, 0], [0, 2], [2, 2]]) {
    let n = 0;
    for (let y = y0; y < y0 + 2; y++) for (let x = x0; x < x0 + 2; x++) if (quarter[x + 4 * y]) n++;
    expect(n, `corner ${x0},${y0}`).toBe(1);
  }
  const half = kept(0.5);
  for (let y = 0; y < 4; y++) expect(half.slice(4 * y, 4 * y + 4).filter(Boolean).length, `row ${y}`).toBe(2);
  // The shader holds the same door.
  const f = compiled(new FaceLayer(1).mesh.material as THREE.Material).fragmentShader;
  expect(f).toContain(`float[ 16 ]( ${SCREEN_DOOR.map((d) => d.toFixed(1)).join(', ')} )`);
});

test('shut, the upper lids cover every white, iris and pupil, seen from in front or half a radian off', () => {
  const g = faceGeometry(), p = g.getAttribute('position'), c = g.getAttribute('closed'), n = g.getAttribute('normal');
  const kind = g.getAttribute('faceKind').array as Uint8Array, index = g.index!.array;
  const f = compiled(new FaceLayer(1).mesh.material as THREE.Material).vertexShader;
  expect(f).toContain(LID_LIFT.toFixed(4));
  expect(LID_LIFT).toBeGreaterThan(0);
  expect(LID_LIFT).toBeLessThan(0.005); // a hair: under a tenth of the shut lid's 0.054 depth
  // Where the vertex stage puts each vertex at blink 1, in float32 as the GPU has it: closed, and a lid vertex (one that
  // moves) LID_LIFT out along its normal.
  const shut = (i: number) => {
    const moves = c.getX(i) !== p.getX(i) || c.getY(i) !== p.getY(i) || c.getZ(i) !== p.getZ(i);
    const lift = moves ? LID_LIFT : 0;
    return new THREE.Vector3(
      Math.fround(c.getX(i) + n.getX(i) * lift), Math.fround(c.getY(i) + n.getY(i) * lift), Math.fround(c.getZ(i) + n.getZ(i) * lift),
    );
  };
  // The shut upper lids' triangles: every corner moves when the eye shuts.
  const moves = (i: number) => c.getX(i) !== p.getX(i) || c.getY(i) !== p.getY(i) || c.getZ(i) !== p.getZ(i);
  const lids: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  for (let t = 0; t < index.length; t += 3) {
    if (moves(index[t]) && moves(index[t + 1]) && moves(index[t + 2])) lids.push([shut(index[t]), shut(index[t + 1]), shut(index[t + 2])]);
  }
  expect(lids.length).toBe(2 * 288);
  // Toward the eye: +z, and eight ways half a radian off it.
  const dirs = [new THREE.Vector3(0, 0, 1)];
  for (let k = 0; k < 6; k++) dirs.push(new THREE.Vector3(Math.sin(0.5) * Math.cos((k * Math.PI) / 3), Math.sin(0.5) * Math.sin((k * Math.PI) / 3), Math.cos(0.5)));
  for (const sign of [-1, 1]) dirs.push(new THREE.Vector3(0, sign * Math.sin(0.5), Math.cos(0.5)));
  const eye = new Set<number>([FACE_KIND.white, FACE_KIND.iris, FACE_KIND.pupil]);
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  // Each eye vertex where it is shut (a pupil sunk PUPIL_SINK), as the vertex stage has it.
  const shutAt = faceAt(1);
  const misses: string[] = [];
  let rays = 0;
  for (let i = 0; i < p.count; i++) {
    // The white's back half is inside the head, where it cannot show (ruling F-1).
    if (!eye.has(kind[i]) || p.getZ(i) < 0.47 - 1e-6) continue;
    const from = new THREE.Vector3().fromArray(shutAt, 3 * i);
    for (const d of dirs) {
      rays++;
      ray.set(from, d);
      if (!lids.some(([x, y, z]) => ray.intersectTriangle(x, y, z, false, hit) !== null)) misses.push(`vertex ${i} (kind ${kind[i]}) toward ${d.toArray().map((v) => v.toFixed(2))}`);
    }
  }
  expect(rays).toBeGreaterThan(6000);
  expect(misses).toEqual([]);
}, 60_000);

test('through a blink, no pupil or white is in front of the closing lid, and what the lid covers it keeps covered', () => {
  // A sweep over blink 0..1 in steps of 0.05. Before it, the graphics session saw a pupil show through the upper lid from
  // about 0.45 to 0.8: the pupil stands 0.003 proud of its iris and the lid passes nearly level with the iris.
  const g = faceGeometry(), p = g.getAttribute('position'), n = g.getAttribute('normal');
  const kind = g.getAttribute('faceKind').array as Uint8Array, index = g.index!.array;
  const K = FACE_KIND, LID = -1, EYE = new Set<number>([K.white, K.iris, K.pupil]);
  // The left eye's triangles and its front vertices. The face is a mirror image across x = 0, and so is the ring of
  // views below, so the right eye is the same sweep mirrored.
  const near = (i: number) => p.getX(i) < -0.05 && p.getX(i) > -0.42 && p.getY(i) > 2.42 && p.getY(i) < 2.7;
  const corners: number[] = [], kinds: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    if (!near(index[t])) continue;
    corners.push(index[t], index[t + 1], index[t + 2]);
    kinds.push(lidMoves(g, index[t]) ? LID : kind[index[t]]);
  }
  const eyeVertices: number[] = [];
  for (let i = 0; i < p.count; i++) if (near(i) && EYE.has(kind[i]) && n.getZ(i) > 0) eyeVertices.push(i);
  expect(kinds.filter((k) => k === LID).length).toBe(288);
  expect(eyeVertices.length).toBeGreaterThan(200);
  const tris = new Triangles(corners, kinds);
  const front = [0, 0, 1], back = [0, 0, -1];
  const views = [front];
  for (let k = 0; k < 6; k++) views.push([Math.sin(0.5) * Math.cos((k * Math.PI) / 3), Math.sin(0.5) * Math.sin((k * Math.PI) / 3), Math.cos(0.5)]);
  // A vertex is in front of the lid, seen from in front, when nothing hides it and, behind it, past its own kind's
  // surfaces, the lid comes before another of the eye's: the lid passes between it and the eye under it. Within LEVEL of
  // the lid it is level with it (the lid's edge, where it meets the eye), not in front.
  const LEVEL = 0.0005;
  const blinks = Array.from({ length: 21 }, (_, s) => s / 20);
  const inFront = (sink: number) => blinks.map((b) => {
    const pos = faceAt(b, sink), counts = { [K.white]: 0, [K.iris]: 0, [K.pupil]: 0 } as Record<number, number>;
    tris.set(pos);
    for (const i of eyeVertices) {
      const o = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
      let hidden = false;
      tris.hits(o, front, front, () => { hidden = true; });
      if (hidden) continue;
      const behind: [number, number][] = [];
      tris.hits(o, back, front, (t, k) => behind.push([t, k]));
      behind.sort((x, y) => x[0] - y[0]);
      const lid = behind.findIndex(([t, k]) => k === LID && t > LEVEL);
      if (lid >= 0 && behind.slice(0, lid).every(([, k]) => k === kind[i]) && behind.slice(lid + 1).some(([, k]) => EYE.has(k))) counts[kind[i]]++;
    }
    return counts;
  });
  const pupils = (sink: number) => inFront(sink).map((c) => c[K.pupil]);
  // The sweep sees what the graphics session saw, and a margin of 0.0005 less still lets a pupil through.
  const bare = pupils(0);
  expect(bare.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(bare.slice(9, 17).every((c) => c > 0), `${bare}`).toBe(true); // blink 0.45 to 0.8
  expect(pupils(PUPIL_SINK - 0.0005).some((c) => c > 0)).toBe(true);
  // With the sink, no pupil and no white is ever in front of the lid. The iris is left out: its top rim stands over the
  // lid's tucked edge from the first step of a blink (Task 5's layered shapes, not a poke through the lid), and it is too
  // little proud of the white (0.004 at its middle) to sink clear without the white showing through it first.
  const sunk = inFront(PUPIL_SINK);
  expect(sunk.map((c) => c[K.pupil])).toEqual(blinks.map(() => 0));
  expect(sunk.map((c) => c[K.white])).toEqual(blinks.map(() => 0));
  expect(PUPIL_SINK).toBeCloseTo(0.003 + 0.001, 9); // the pupil's 0.003 proud, and the margin
  // From the blink at which the lid first covers a vertex, seen from in front or half a radian off, it stays covered.
  const covered = new Set<number>(), uncovered: string[] = [];
  for (const b of blinks) {
    const pos = faceAt(b);
    tris.set(pos);
    for (const i of eyeVertices) {
      const o = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
      views.forEach((d, v) => {
        let byLid = false;
        tris.hits(o, d, d, (_, k) => { if (k === LID) byLid = true; });
        const key = 8 * i + v;
        if (byLid) covered.add(key);
        else if (covered.has(key)) uncovered.push(`vertex ${i} (kind ${kind[i]}) view ${v} at blink ${b}`);
      });
    }
  }
  expect(covered.size).toBeGreaterThan(eyeVertices.length * views.length * 0.9);
  expect(uncovered).toEqual([]);
}, 120_000);

test('at the bind pose, an anchored face is where the fit puts it on the body', () => {
  for (const id of ['OldClassy_Male', 'Casual_Female', 'Chef_Male'] as const) {
    const t = kitBodies().get(id)!;
    const person = makePerson(t, PALETTE);
    person.position.set(2, 0, -5);
    person.rotation.y = 0.8;
    const [mesh] = skinnedMeshes(person);
    // The kit's bones come in the pack's rest pose, which is not the pose its bone inverses were bound in: pose() puts
    // them there.
    mesh.skeleton.pose();
    person.updateMatrixWorld(true);
    const head = person.getObjectByName('Head')!;
    expect(head, id).toBeDefined();
    const a = faceAnchor(mesh, t)!, fit = faceFit(t)!;
    expect(a, id).not.toBeNull();
    const viaHead = head.matrixWorld.clone().multiply(a), onBody = mesh.matrixWorld.clone().multiply(fit);
    const pos = faceGeometry().getAttribute('position');
    let worst = 0;
    for (let i = 0; i < pos.count; i += 7) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i);
      worst = Math.max(worst, p.clone().applyMatrix4(viaHead).distanceTo(p.clone().applyMatrix4(onBody)));
    }
    expect(worst, id).toBeLessThan(1e-5);
  }
}, 60_000);

test('in any pose, on every body of the kit, an anchored face moves as the body\'s own Face part does', () => {
  expect(BODY_IDS.length).toBe(16);
  for (const id of BODY_IDS) {
    const t = kitBodies().get(id)!;
    const person = makePerson(t, PALETTE);
    person.position.set(-1, 0, 4);
    person.rotation.y = -2.1;
    const [mesh] = skinnedMeshes(person);
    // The pack's rest pose, the head turned and nodding and the neck bent, and the proportions on (the narrower head).
    const head = person.getObjectByName('Head')!, neck = person.getObjectByName('Neck')!;
    head.rotation.x += 0.4;
    head.rotation.y -= 0.6;
    neck.rotation.z += 0.3;
    applyProportions(proportionBones(person)!);
    expect(head.scale.x, id).toBe(0.396);
    person.updateMatrixWorld(true);
    // Every Face vertex is the Head bone's alone, which is what lets one matrix carry the face.
    const g = mesh.geometry, part = g.getAttribute('part'), pos = g.getAttribute('position'), face = t.parts.indexOf('Face');
    const skinIndex = g.getAttribute('skinIndex'), skinWeight = g.getAttribute('skinWeight');
    const headBone = mesh.skeleton.bones.indexOf(head as THREE.Bone);
    expect(headBone, id).toBeGreaterThanOrEqual(0);
    // Where three's skinning puts each Face vertex, and where the anchor puts the same mesh-space point.
    const follow = head.matrixWorld.clone().multiply(faceAnchor(mesh, t)!).multiply(faceFit(t)!.invert());
    const skinned = new THREE.Vector3(), anchored = new THREE.Vector3();
    let worst = 0, checked = 0, worstWeight = 0;
    for (let i = 0; i < pos.count; i++) {
      if (part.getX(i) !== face) continue;
      checked++;
      let onHead = 0;
      for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === headBone) onHead += skinWeight.getComponent(i, k);
      worstWeight = Math.max(worstWeight, Math.abs(onHead - 1));
      anchored.fromBufferAttribute(pos, i).applyMatrix4(follow);
      mesh.applyBoneTransform(i, skinned.fromBufferAttribute(pos, i)).applyMatrix4(mesh.matrixWorld);
      worst = Math.max(worst, skinned.distanceTo(anchored));
    }
    expect(checked, id).toBeGreaterThan(100);
    expect(worstWeight, id).toBeLessThan(1e-6);
    expect(worst, id).toBeLessThan(1e-6);
  }
}, 120_000);

test('a body without a Head bone gets no anchor, nor one without a Face part', () => {
  const t = prepareBody(synthBody(['Skin', 'Face']));
  expect(t.parts).toContain('Face');
  expect(faceAnchor(skinnedMeshes(makePerson(t, PALETTE))[0], t)).toBeNull();
  // The synthetic body's second bone named Head: with a Face part it gets one, without none.
  const withHead = (parts: string[]) => {
    const root = synthBody(parts);
    root.getObjectByName('LowerLegL')!.name = 'Head';
    return prepareBody(root);
  };
  const faced = withHead(['Skin', 'Face']), faceless = withHead(['Skin', 'Shirt']);
  expect(faceAnchor(skinnedMeshes(makePerson(faced, PALETTE))[0], faced)).toBeInstanceOf(THREE.Matrix4);
  expect(faceAnchor(skinnedMeshes(makePerson(faceless, PALETTE))[0], faceless)).toBeNull();
});

test("the stand-ins reach the face program as Task 8's literals did: the skin and brow roughness and the brow tone, byte for byte", () => {
  // Task 8 held the attire set's painted stand-ins as literals; the face layer now reads them from the set by layer name
  // (layerStandIns). These are the only places they reach the program, each pinned to the literal it replaced, in the
  // compiled text itself.
  const OLD = { skinRough: 0.5548, hairRough: 0.5012, hairFlat: 244 };
  const skin = ROLE_LOOK[ROLE_INDEX.skin].rough * OLD.skinRough, brow = ROLE_LOOK[ROLE_INDEX.hair].rough * OLD.hairRough;
  const tone = 0.8 * new THREE.Color().setRGB(OLD.hairFlat / 255, 0, 0, THREE.SRGBColorSpace).r;
  expect(FACE_KIND_LOOK[FACE_KIND.skin].rough).toBe(skin);
  expect(FACE_KIND_LOOK[FACE_KIND.brow].rough).toBe(brow);
  expect(BROW_TONE).toBe(tone);
  const s = compiled(new FaceLayer(1).mesh.material as THREE.Material), text = `${s.vertexShader}\n${s.fragmentShader}`;
  const rough = /const float FACE_ROUGH\[ \d+ \] = float\[ \d+ \]\(([^;]*)\);/.exec(text);
  expect(rough).not.toBeNull();
  const values = rough![1].split(',').map((x) => x.trim());
  expect(values[FACE_KIND.skin]).toBe(String(skin));
  expect(values[FACE_KIND.brow]).toBe(String(brow));
  expect(text).toContain(`faceColour = aHair * ${tone.toFixed(4)};`);
});

// ---- The sun's shadow where a lid or the nose turns from it (mini-lane term-face) ----------------------------------------

/** three's directional normal-offset line in shadowmap_vertex, and the scaled one the body and the face layer swap it for. */
const THREE_DIR_LINE = 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );';
const TERM_DIR_LINE =
  'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * ( directionalLightShadows[ i ].shadowNormalBias * bodyTerminator( shadowWorldNormal, directionalShadowMatrix[ i ] ) ), 0 );';
const sha = (t: string): string => createHash('sha256').update(t).digest('hex');
/** The expression and material programs without the lighting patches (three r187). */
const FACE_TEXT_HASH = {
  vertex: 'e94775d5fac1a98ac217b1e584e3a7de4f60a277e21e2f49dbbc46fea60d0623',
  fragment: 'e94e5bcf8a54ca4e5e3be19a2533c80044468287379e829bdb1e3484995de4de',
} as const;

test("the face's sun shadow is looked up further out along the normal as a lid or the nose turns from the sun; the fire's and the lantern's lines are three's", () => {
  const chunk = THREE.ShaderChunk.shadowmap_vertex;
  expect(chunk.split(THREE_DIR_LINE).length).toBe(2);
  const v = compiled(new FaceLayer(1).mesh.material as THREE.Material).vertexShader;
  const want = chunk.replace(THREE_DIR_LINE, TERM_DIR_LINE);
  expect(v).not.toContain('#include <shadowmap_vertex>');
  expect(v).toContain(want);
  expect(v).not.toContain(THREE_DIR_LINE);
  const was = chunk.split('\n'), now = want.split('\n');
  expect(now.filter((line, i) => line !== was[i])).toEqual([was.find((l) => l.includes(THREE_DIR_LINE))!.replace(THREE_DIR_LINE, TERM_DIR_LINE)]);
  for (const name of ['pointLightShadows[ i ].shadowNormalBias', 'spotLightShadows[ i ].shadowNormalBias']) {
    const line = was.find((l) => l.includes(name))!;
    expect(v.split(line).length, name).toBe(2);
  }
  // The scale and its uniform are declared after three's common, before main, as the body declares them.
  expect(v.indexOf('uniform float uTermK;')).toBeGreaterThan(v.indexOf('#include <common>'));
  expect(v.indexOf('float bodyTerminator( vec3 n, mat4 shadowMatrix ) {')).toBeGreaterThan(v.indexOf('uniform float uTermK;'));
  expect(v.indexOf('float bodyTerminator( vec3 n, mat4 shadowMatrix ) {')).toBeLessThan(v.indexOf('void main()'));
  expect(v.split('uTermK').length - 1).toBe(2);
  // The fragment stage is untouched by it.
  expect(compiled(new FaceLayer(1).mesh.material as THREE.Material).fragmentShader).not.toContain('uTermK');
});

test("the face program's text apart from the terminator, probe, complexion and eye reflection remains intact", () => {
  expect(THREE.REVISION).toBe('187'); // the hashes are of r187's shaders: a new three needs them taken again, with the lines out
  const chunk = THREE.ShaderChunk.shadowmap_vertex, plain = chunk;
  const s = compiled(new FaceLayer(1).mesh.material as THREE.Material);
  const decl = `${TERMINATOR_PARS}\n`;
  expect(s.vertexShader.split(decl).length).toBe(2);
  const out = s.vertexShader.replace(decl, '').replace(plain.replace(THREE_DIR_LINE, TERM_DIR_LINE), '#include <shadowmap_vertex>');
  const stock = out.replace('attribute vec4 aProbe;\nvarying vec4 personLight;\n', '').replace('personLight = aProbe;\n\t', '');
  expect(sha(stock.replace(COMPLEXION.varying, '').replace(COMPLEXION.vertex, '').replace(LASH_FADE, ''))).toBe(FACE_TEXT_HASH.vertex);
  expect(s.fragmentShader).toContain(PROBE_GLSL);
  const base = s.fragmentShader.replace('varying vec4 personLight;\nuniform float uFigureDay;\n', '').replace('\n' + PROBE_GLSL + SKIN_LIGHT + EYE_GLINT, '');
  expect(sha(base.replace(COMPLEXION.varying, '').replace(COMPLEXION.pixel, '').replace(COMPLEXION.fragment, ''))).toBe(FACE_TEXT_HASH.fragment);
});

test('the face and every body hold the one uTermK object, at TERMINATOR_K; the face key is unchanged and two faces with different presets share one program', () => {
  const [a, b] = [new FaceLayer(2), new FaceLayer(9)].map((l) => l.mesh.material as THREE.MeshPhysicalMaterial);
  expect(a.customProgramCacheKey()).toBe('peopleFace');
  expect(FACE_PROGRAM).toBe('peopleFace');
  const [sa, sb] = [compiled(a), compiled(b)];
  expect(sa.vertexShader).toBe(sb.vertexShader);
  expect(sa.fragmentShader).toBe(sb.fragmentShader);
  expect(a.onBeforeCompile.toString()).toBe(b.onBeforeCompile.toString());
  expect(sa.uniforms.uTermK).toBe(sb.uniforms.uTermK);
  expect(sa.uniforms.uTermK.value).toBe(TERMINATOR_K);
  const body = compiled(bodyMaterial(kitBodies().get('Casual_Male')!, layeredStub()));
  expect(sa.uniforms.uTermK).toBe(body.uniforms.uTermK); // toBe: the same object, not a copy
  expect(sa.uniforms.uTermK).toBe(TERM_K);
  expect(TERMINATOR_K).toBe(5);
});
