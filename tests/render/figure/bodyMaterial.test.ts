import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { KIT_PATH } from '../../../scripts/bakeKit';
import { BODY_IDS, type BodyId } from '../../../src/people/bodies';
import { CAST, paletteFor } from '../../../src/people/cast';
import { PART_ROLE, makePerson, type BodyTemplate, type CharacterKit } from '../../../src/render/characters';
import {
  BODY_DEPTH_PROGRAM, BODY_PROGRAM, FACE_PARTS, ROLE_INDEX, ROLE_LOOK, bodyDepthMaterial, bodyFrame, bodyMaterial, disposeBodyMaterial,
  dressPerson, faceTable, roleTable, setFaceHidden, type RoleLook,
} from '../../../src/render/figure/bodyMaterial';
import { PAGE_GLOW_KEY } from '../../../src/render/gfx/pageGlow';
import { DISPLAY_HOLD_KEY } from '../../../src/render/gfx/unlit';
import { decodeKit } from '../../../src/render/kitFile';
import { PeopleView } from '../../../src/render/people';
import { layeredStub } from './layeredStub';

// The body material (Task 6, rulings F1, F3, F4, F12): one MeshPhysicalMaterial per person, one program for all of
// them, the look of each vertex picked by its part's role, the cloth's coordinates made from the bind pose.

let kit: CharacterKit | null = null;
/** The committed kit, decoded once. */
function committedKit(): CharacterKit {
  if (!kit) {
    const f = readFileSync(KIT_PATH);
    kit = decodeKit(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer, BODY_IDS);
  }
  return kit;
}
/** The committed kit's bodies. */
const kitBodies = (): ReadonlyMap<BodyId, BodyTemplate> => committedKit().bodies;

interface Shader { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }
/** A copy of three's physical shaders, as the renderer hands them to onBeforeCompile. */
const physical = (): Shader => ({
  vertexShader: THREE.ShaderLib.physical.vertexShader,
  fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
});
/** `m`'s onBeforeCompile run on a copy of three's physical shaders. */
function compiled(m: THREE.Material): Shader {
  const s = physical();
  m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return s;
}

const figureOf = (person: THREE.Object3D): THREE.SkinnedMesh => person.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;

/** The numbers of the `const <type> NAME[ 7 ] = <type>[ 7 ]( ... );` array in `glsl`. */
function constArray(glsl: string, name: string): number[] {
  const m = new RegExp(`const (?:float|vec3) ${name}\\[ 7 \\] = (?:float|vec3)\\[ 7 \\]\\(([^;]*)\\);`).exec(glsl);
  if (!m) throw new Error(`no ${name} in the shader`);
  return m[1].replace(/vec3\(/g, '').replace(/\)/g, '').split(',').map(Number);
}

test('every part of every body has the role PART_ROLE gives it, the Face part features', () => {
  expect(ROLE_INDEX).toEqual({ skin: 0, hair: 1, shirt: 2, trousers: 3, accent: 4, features: 5, keep: 6 });
  for (const [id, t] of kitBodies()) {
    const table = roleTable(t.parts);
    expect(table).toBeInstanceOf(Float32Array);
    expect(table.length).toBe(8);
    t.parts.forEach((p, i) => expect(table[i], `${id} ${p}`).toBe(ROLE_INDEX[PART_ROLE[p] ?? 'keep']));
    expect(table[t.parts.indexOf('Face')], id).toBe(ROLE_INDEX.features);
  }
  expect(() => roleTable(Array.from({ length: 8 }, (_, i) => `P${i}`))).not.toThrow();
  expect(() => roleTable(Array.from({ length: 9 }, (_, i) => `P${i}`))).toThrow();
  // The material carries its body's table.
  const t = kitBodies().get('Doctor_Female')!;
  expect(compiled(bodyMaterial(t, layeredStub())).uniforms.uRoleOfPart.value).toEqual(roleTable(t.parts));
});

test('the role looks are the mockup\'s', () => {
  // The task's table, from the mockup's naturalMat: the '—' cells are 0, [0, 0, 0] and 0 (F-8).
  const want: RoleLook[] = [
    { albedo: false, rough: 0.55, normal: 0.3, sheen: 0.18, sheenRough: 0.5, sheenTo: [0.9, 0.4, 0.3], sheenMix: 0.5, spec: 0.45 }, // skin
    { albedo: true, rough: 1, normal: 1, sheen: 0.5, sheenRough: 0.35, sheenTo: [1, 1, 1], sheenMix: 0.3, spec: 0.7 }, // hair
    { albedo: true, rough: 1, normal: 1, sheen: 0.9, sheenRough: 0.7, sheenTo: [1, 1, 1], sheenMix: 0.45, spec: 0.3 }, // shirt
    { albedo: true, rough: 1, normal: 1, sheen: 0.6, sheenRough: 0.75, sheenTo: [1, 1, 1], sheenMix: 0.35, spec: 0.3 }, // trousers
    { albedo: true, rough: 1, normal: 1, sheen: 0, sheenRough: 0, sheenTo: [0, 0, 0], sheenMix: 0, spec: 1 }, // accent
    { albedo: false, rough: 0.35, normal: 0, sheen: 0, sheenRough: 0, sheenTo: [0, 0, 0], sheenMix: 0, spec: 1 }, // features
    { albedo: false, rough: 0.6, normal: 0, sheen: 0, sheenRough: 0, sheenTo: [0, 0, 0], sheenMix: 0, spec: 1 }, // keep
  ];
  expect(ROLE_LOOK).toEqual(want);
  // ...and the shader's constant arrays are that table, row for row (the colours already linear: not converted).
  const f = compiled(bodyMaterial(kitBodies().get('Casual_Male')!, layeredStub())).fragmentShader;
  expect(constArray(f, 'ROLE_ALBEDO')).toEqual(want.map((r) => (r.albedo ? 1 : 0)));
  expect(constArray(f, 'ROLE_ROUGH')).toEqual(want.map((r) => r.rough));
  expect(constArray(f, 'ROLE_NORMAL')).toEqual(want.map((r) => r.normal));
  expect(constArray(f, 'ROLE_SHEEN')).toEqual(want.map((r) => r.sheen));
  expect(constArray(f, 'ROLE_SHEEN_ROUGH')).toEqual(want.map((r) => r.sheenRough));
  expect(constArray(f, 'ROLE_SHEEN_TO')).toEqual(want.flatMap((r) => r.sheenTo));
  expect(constArray(f, 'ROLE_SHEEN_MIX')).toEqual(want.map((r) => r.sheenMix));
  expect(constArray(f, 'ROLE_SPEC')).toEqual(want.map((r) => r.spec));
  // Roles 0-4 read the attire layer of their own index; features and keep read no map.
  expect(constArray(f, 'ROLE_LAYERED')).toEqual([1, 1, 1, 1, 1, 0, 0]);
});

test('eighteen people share one program', () => {
  const maps = layeredStub(), [a, b] = [bodyMaterial(kitBodies().get('Chef_Female')!, maps), bodyMaterial(kitBodies().get('Worker_Male')!, maps)];
  expect(a.customProgramCacheKey()).toBe(BODY_PROGRAM); expect(b.customProgramCacheKey()).toBe(BODY_PROGRAM);
  const [sa, sb] = [compiled(a), compiled(b)]; // onBeforeCompile run on copies of three's physical shaders
  expect(sa.vertexShader).toBe(sb.vertexShader); expect(sa.fragmentShader).toBe(sb.fragmentShader);
  expect(sa.uniforms.uRoleOfPart).not.toBe(sb.uniforms.uRoleOfPart); // each its own table
  expect(sa.uniforms.uAttireMap).toBe(maps.map); // the shared holder: a paint landing reaches everyone

  // The whole cast: one key, one text, no defines of its own; per-person data in uniforms of its own, the maps shared.
  const people = CAST.map((d) => bodyMaterial(kitBodies().get(d.body)!, maps));
  expect(people.length).toBe(18);
  const shaders = people.map(compiled);
  expect(new Set(people.map((m) => m.customProgramCacheKey()))).toEqual(new Set([BODY_PROGRAM]));
  expect(new Set(shaders.map((s) => s.vertexShader)).size).toBe(1);
  expect(new Set(shaders.map((s) => s.fragmentShader)).size).toBe(1);
  expect(new Set(people.map((m) => m.onBeforeCompile.toString())).size).toBe(1);
  for (const m of people) expect(m.defines).toEqual(new THREE.MeshPhysicalMaterial().defines);
  for (const name of ['uRoleOfPart', 'uFaceOfPart', 'uFrame', 'uFaceHidden']) {
    expect(new Set(shaders.map((s) => s.uniforms[name])).size, name).toBe(18);
  }
  for (const [name, holder] of [['uAttireMap', maps.map], ['uAttireNormal', maps.normalMap], ['uAttireRough', maps.roughnessMap]] as const) {
    for (const s of shaders) expect(s.uniforms[name], name).toBe(holder);
  }
  expect(new Set(shaders.map((s) => s.uniforms.uMetres)).size).toBe(1);
  expect(sa.uniforms.uMetres.value).toBe(maps.metres);
  // A paint landing: the holder's value changes, and every person's program reads the new texture.
  const painted = new THREE.DataArrayTexture(new Uint8Array(4 * 5), 1, 1, 5);
  maps.map.value = painted;
  for (const s of shaders) expect(s.uniforms.uAttireMap.value).toBe(painted);
});

test('the body program\'s key is its own in the game', () => {
  const keys = [BODY_PROGRAM, PAGE_GLOW_KEY, DISPLAY_HOLD_KEY, new THREE.MeshPhysicalMaterial().customProgramCacheKey()];
  expect(new Set(keys).size).toBe(keys.length);
  // No other source file names it: every other material's key is something else.
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name));
      else if (e.name.endsWith('.ts')) files.push(join(dir, e.name));
    }
  };
  walk('src');
  const naming = files.filter((f) => readFileSync(f, 'utf8').includes(`'${BODY_PROGRAM}'`));
  expect(naming.map((f) => f.split(/[\\/]/).slice(-2).join('/'))).toEqual(['figure/bodyMaterial.ts']);
});

/** The chunks the material puts its own text in place of. */
const REPLACED = ['#include <map_fragment>', '#include <roughnessmap_fragment>', '#include <normal_fragment_maps>'];
/** The chunks it adds to, after them: which shader each is in. */
const APPENDED: ['vertexShader' | 'fragmentShader', string][] = [
  ['vertexShader', '#include <common>'],
  ['vertexShader', '#include <begin_vertex>'],
  ['vertexShader', '#include <skinning_vertex>'],
  ['fragmentShader', '#include <common>'],
  ['fragmentShader', '#include <lights_physical_fragment>'],
];

test('every chunk it replaces is in three\'s physical shader, and is gone after', () => {
  const src = physical(), out = compiled(bodyMaterial(kitBodies().get('Suit_Female')!, layeredStub()));
  for (const chunk of REPLACED) {
    expect(src.fragmentShader.split(chunk).length, chunk).toBe(2); // there, once
    expect(out.fragmentShader, chunk).not.toContain(chunk); // replaced: gone
  }
  // The ones it appends to (F-7): there once before and after, and the text after each differs, so each found its anchor.
  const following = (s: string, chunk: string): string => s.slice(s.indexOf(chunk) + chunk.length, s.indexOf(chunk) + chunk.length + 120);
  for (const [which, chunk] of APPENDED) {
    expect(src[which].split(chunk).length, `${which} ${chunk}`).toBe(2);
    expect(out[which].split(chunk).length, `${which} ${chunk}`).toBe(2);
    expect(following(out[which], chunk), `${which} ${chunk}`).not.toBe(following(src[which], chunk));
  }
  // Nothing else of three's is touched: every other include is still there.
  for (const which of ['vertexShader', 'fragmentShader'] as const) {
    const includes = (s: string): string[] => s.match(/#include <\w+>/g) ?? [];
    expect(includes(out[which])).toEqual(includes(src[which]).filter((c) => which === 'vertexShader' || !REPLACED.includes(c)));
  }
});

test('the cloth: derivatives before the role, the role a plain varying rounded, the axis guarded, one tangent frame from the same derivatives', () => {
  const { vertexShader: v, fragmentShader: f } = compiled(bodyMaterial(kitBodies().get('Casual2_Female')!, layeredStub()));
  // No flat varying (I1): ANGLE emulates one with a geometry shader on D3D11 and rebuilt index buffers on Metal. The role
  // is a float, the same at a triangle's three corners (one part a triangle: the fold test), rounded and clamped.
  expect(v).not.toMatch(/\bflat\b/);
  expect(f).not.toMatch(/\bflat\b/);
  expect(v).toContain('varying float vRole;');
  expect(v).toContain('vRole = uRoleOfPart[ bodyPart ];');
  expect(f).toContain('varying float vRole;');
  const main = f.slice(f.indexOf('void main()'));
  expect(main).toContain(`int bodyRole = clamp( int( vRole + 0.5 ), 0, ${ROLE_LOOK.length - 1} );`);
  expect(main.split('vRole').length - 1).toBe(1); // read once, by that rounding; everything after reads bodyRole
  expect(main).not.toMatch(/\[ vRole \]/);
  // Every derivative the material takes comes before anything reads the role, and nothing branches on it.
  const derivatives = [...main.matchAll(/\bdF(?:dx|dy)\s*\(/g)].map((m) => m.index);
  expect(derivatives.length).toBe(6); // a's two, v's two, the view position's two
  expect(Math.max(...derivatives)).toBeLessThan(main.indexOf('vRole'));
  expect(Math.max(...derivatives)).toBeLessThan(main.indexOf('bodyRole'));
  const roleLines = main.split('\n').filter((l) => l.includes('bodyRole') || l.includes('vRole'));
  expect(roleLines.length).toBeGreaterThan(8);
  for (const line of roleLines) expect(line).not.toMatch(/\bif\b|\?|\bfor\b|\bwhile\b|\bswitch\b/);
  // atan(0, 0) cannot happen: a point on the body's axis is moved off it first.
  expect(main).toMatch(/bodyAround\.y \+= 1e-6 \* step\( dot\( bodyAround, bodyAround \), 1e-12 \);\s*float bodyA = atan\( bodyAround\.x, bodyAround\.y \)/);
  // Each map is read with the cloth's derivatives, and the normal map's frame is built from the same ones.
  const reads = [...main.matchAll(/textureGrad\( (uAttire\w+), bodyAt, bodyGx, bodyGy \)/g)].map((m) => m[1]);
  expect(reads).toEqual(['uAttireMap', 'uAttireNormal', 'uAttireRough']);
  expect(main).toContain('vec3 bodyT = bodyQ1p * bodyGx.x + bodyQ0p * bodyGy.x;');
  expect(main).toContain('vec3 bodyB = bodyQ1p * bodyGx.y + bodyQ0p * bodyGy.y;');
  // The seam: the derivative of a, taken modulo its jump of 4.
  expect(main).toContain('bodyDa -= 4.0 * floor( bodyDa / 4.0 + 0.5 );');
});

test('nothing glows and nothing is see-through', () => {
  const m = bodyMaterial(kitBodies().get('Worker_Female')!, layeredStub());
  expect(m).toBeInstanceOf(THREE.MeshPhysicalMaterial);
  expect(m.emissive.getHex()).toBe(0);
  expect(m.emissiveMap).toBeNull();
  expect(m.toneMapped).toBe(true);
  expect(m.transparent).toBe(false);
  expect(m.opacity).toBe(1);
  expect(m.alphaTest).toBe(0);
  expect(m.side).toBe(THREE.FrontSide);
  expect(m.flatShading).toBe(false);
  expect(m.vertexColors).toBe(true);
  expect(m.color.getHex()).toBe(0xffffff); // the person's colour is the vertex colour alone
  // Sheen on, for every person, so its program has it; clearcoat off (F4); nothing else that would change the program.
  expect(m.sheen).toBe(1);
  expect(m.clearcoat).toBe(0);
  expect(m.transmission).toBe(0);
  expect(m.iridescence).toBe(0);
  expect(m.anisotropy).toBe(0);
  expect(m.dispersion).toBe(0);
  for (const map of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.envMap]) expect(map).toBeNull();
});

test('hiding the face is one uniform: no new program, no needsUpdate', () => {
  const m = bodyMaterial(kitBodies().get('Suit_Male')!, layeredStub()), v = m.version;
  const before = compiled(m);
  expect(before.uniforms.uFaceHidden.value).toBe(0);
  setFaceHidden(m, true);
  expect(m.version).toBe(v); expect(compiled(m).uniforms.uFaceHidden.value).toBe(1);
  expect(before.uniforms.uFaceHidden.value).toBe(1); // the very holder a compiled program already reads
  expect(compiled(m).vertexShader).toBe(before.vertexShader);
  expect(m.customProgramCacheKey()).toBe(BODY_PROGRAM);
  setFaceHidden(m, false);
  expect(m.version).toBe(v); expect(before.uniforms.uFaceHidden.value).toBe(0);
});

test('the model\'s face features fold away on the real kit, after skinning, and nothing else does', () => {
  expect(FACE_PARTS).toEqual(['Face', 'Eyes', 'Eyebrows']);
  expect([...faceTable(['Skin', 'Eyes', 'Hair', 'Eyebrows', 'Face'])]).toEqual([0, 1, 0, 1, 1, 0, 0, 0]);
  expect(() => faceTable(Array.from({ length: 9 }, (_, i) => `P${i}`))).toThrow();
  const maps = layeredStub();
  for (const [id, t] of kitBodies()) {
    const face = faceTable(t.parts);
    t.parts.forEach((p, i) => expect(face[i], `${id} ${p}`).toBe(FACE_PARTS.includes(p) ? 1 : 0));
    expect(face[t.parts.indexOf('Face')], id).toBe(1); // every body has the model's face
    expect(compiled(bodyMaterial(t, maps)).uniforms.uFaceOfPart.value, id).toEqual(face);
    // No triangle spans two parts: folding a part's vertices to one point leaves no triangle of it and stretches no
    // other, and the role, a plain varying, is the same at every triangle's three corners (I1).
    const part = t.mesh.geometry.getAttribute('part'), index = t.mesh.geometry.index!;
    let folded = 0, mixed = 0;
    for (let k = 0; k < index.count; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => part.getX(index.getX(k + j)));
      if (a !== b || b !== c) mixed++;
      else if (face[a] === 1) folded++;
    }
    expect(mixed, id).toBe(0);
    expect(folded, id).toBeGreaterThan(0);
  }
  // In the vertex shader: after skinning, before the vertex is projected.
  const v = compiled(bodyMaterial(kitBodies().get('Casual3_Male')!, maps)).vertexShader;
  const skinned = v.indexOf('#include <skinning_vertex>'), fold = v.indexOf('uFaceOfPart[ bodyPart ]'), project = v.indexOf('#include <project_vertex>');
  expect(skinned).toBeGreaterThan(0);
  expect(fold).toBeGreaterThan(skinned);
  expect(fold).toBeLessThan(project);
  expect(v).toContain('transformed *= 1.0 - uFaceHidden * uFaceOfPart[ bodyPart ];');
});

test('a body\'s frame turns its mesh units into its own metres', () => {
  const maps = layeredStub(), v = new THREE.Vector3();
  for (const [id, t] of kitBodies()) {
    t.root.updateMatrixWorld(true);
    const pos = t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const local = new THREE.Box3().setFromBufferAttribute(pos), world = new THREE.Box3();
    // The bind pose (the T-pose the vertices are stored in) placed in the world, each vertex through the whole chain of
    // matrices to the root, whose scale makes metres. Not the skinned figure: the template's bones rest in another pose.
    for (let i = 0; i < pos.count; i++) world.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(t.mesh.matrixWorld));
    const f = bodyFrame(t);
    expect(Math.abs(f.km * (local.max.y - local.min.y) - (world.max.y - world.min.y)), id).toBeLessThan(1e-4);
    expect(f.y0, id).toBe(local.min.y);
    expect(f.cx, id).toBeCloseTo((local.min.x + local.max.x) / 2, 9);
    expect(f.cz, id).toBeCloseTo((local.min.z + local.max.z) / 2, 9);
    expect((compiled(bodyMaterial(t, maps)).uniforms.uFrame.value as THREE.Vector4).toArray(), id).toEqual([f.cx, f.cz, f.y0, f.km]);
  }
});

test('dressPerson gives the person its own material and keeps the shared geometry', () => {
  const t = kitBodies().get('Doctor_Female')!, maps = layeredStub();
  const templateMaterial = t.mesh.material;
  const [a, b] = [makePerson(t, paletteFor(CAST[0].id)), makePerson(t, paletteFor(CAST[1].id))];
  const [ma, mb] = [figureOf(a), figureOf(b)];
  const [ga, gb] = [ma.geometry, mb.geometry];
  const [da, db] = [dressPerson(a, t, maps), dressPerson(b, t, maps)];
  expect(ma.material).toBe(da);
  expect(mb.material).toBe(db);
  expect(da).not.toBe(db); // one each
  expect(da.customProgramCacheKey()).toBe(db.customProgramCacheKey()); // one program
  expect(t.mesh.material).toBe(templateMaterial); // the template's own is left as it was
  expect(ma.geometry).toBe(ga);
  expect(mb.geometry).toBe(gb);
  for (const name of Object.keys(t.mesh.geometry.attributes)) {
    if (name !== 'color') expect(ga.getAttribute(name), name).toBe(t.mesh.geometry.getAttribute(name));
  }
  expect(ga.index).toBe(t.mesh.geometry.index);
  expect(ga.getAttribute('color')).not.toBe(gb.getAttribute('color')); // each person's colours, as makePerson painted them
  expect(compiled(da).uniforms.uRoleOfPart.value).toEqual(roleTable(t.parts));
  expect(() => dressPerson(new THREE.Group(), t, maps)).toThrow();
});

test('a person\'s body material is freed with the person, once, and never the attire or the template\'s', () => {
  const k = committedKit(), maps = layeredStub();
  const textures = [maps.map.value, maps.normalMap.value, maps.roughnessMap.value];
  let texturesFreed = 0;
  for (const tex of textures) tex.addEventListener('dispose', () => texturesFreed++);
  const count = (m: THREE.Material): (() => number) => {
    let n = 0;
    m.addEventListener('dispose', () => n++);
    return () => n;
  };

  // One person: freed once, however often asked; an undressed person's material (the template's, shared) never.
  const t = k.bodies.get('Suit_Female')!;
  const dressed = makePerson(t, paletteFor(CAST[3].id)), plain = makePerson(t, paletteFor(CAST[4].id));
  const m = dressPerson(dressed, t, maps), body = count(m), template = count(t.mesh.material as THREE.Material);
  disposeBodyMaterial(dressed);
  expect(body()).toBe(1);
  disposeBodyMaterial(dressed); // a second dispose is harmless
  expect(body()).toBe(1);
  disposeBodyMaterial(plain);
  disposeBodyMaterial(new THREE.Group()); // nothing to free
  expect(template()).toBe(0);
  expect(() => setFaceHidden(m, true)).toThrow(); // freed: no longer a body material

  // The people view frees each dressed figure's material with the figure, the attire left to the session.
  const view = new PeopleView();
  view.setKit(k);
  const materials = CAST.map((d) => {
    const fig = view.figure(d.id)!;
    return count(dressPerson(fig.root, k.bodies.get(d.body)!, maps));
  });
  expect(materials).toHaveLength(18);
  view.dispose();
  expect(materials.map((n) => n())).toEqual(materials.map(() => 1));
  view.dispose(); // again: nothing more
  expect(materials.map((n) => n())).toEqual(materials.map(() => 1));
  expect(texturesFreed).toBe(0);
  expect(template()).toBe(0);
});

// ---- The body's depth: a part the colour pass folds away casts nothing either ------------------------------------------

/** `m`'s onBeforeCompile run on a copy of three's depth shaders, as the shadow pass hands them to it. */
function depthCompiled(m: THREE.Material): Shader {
  const s: Shader = {
    vertexShader: THREE.ShaderLib.depth.vertexShader,
    fragmentShader: THREE.ShaderLib.depth.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.depth.uniforms),
  };
  m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return s;
}

const FOLD = 'transformed *= 1.0 - uFaceHidden * uFaceOfPart[ bodyPart ];';

test("eighteen people's depth materials share one program, keyed apart, each folding with its own body's switch", () => {
  const maps = layeredStub();
  const bodies = CAST.map((d) => bodyMaterial(kitBodies().get(d.body)!, maps));
  const depths = bodies.map(bodyDepthMaterial);
  for (const d of depths) expect(d).toBeInstanceOf(THREE.MeshDepthMaterial);
  expect(new Set(depths.map((d) => d.customProgramCacheKey()))).toEqual(new Set([BODY_DEPTH_PROGRAM]));
  const keys = [BODY_DEPTH_PROGRAM, BODY_PROGRAM, PAGE_GLOW_KEY, DISPLAY_HOLD_KEY, new THREE.MeshDepthMaterial().customProgramCacheKey()];
  expect(new Set(keys).size).toBe(keys.length);
  // One text, and nothing else a program is keyed by differs from three's own depth material: one program for all.
  const shaders = depths.map(depthCompiled);
  expect(new Set(shaders.map((sh) => sh.vertexShader)).size).toBe(1);
  expect(shaders[0].fragmentShader).toBe(THREE.ShaderLib.depth.fragmentShader);
  expect(new Set(depths.map((d) => d.onBeforeCompile.toString())).size).toBe(1);
  const plain = new THREE.MeshDepthMaterial();
  for (const d of depths) {
    expect(d.defines).toEqual(plain.defines);
    expect([d.depthPacking, d.side, d.shadowSide, d.alphaTest, d.map, d.alphaMap, d.displacementMap, d.wireframe]).toEqual(
      [plain.depthPacking, plain.side, plain.shadowSide, plain.alphaTest, plain.map, plain.alphaMap, plain.displacementMap, plain.wireframe],
    );
  }
  // A material each, since the switch is each body's own: the very holders its colour pass reads, and nothing more.
  shaders.forEach((sh, i) => {
    const colour = compiled(bodies[i]);
    expect(sh.uniforms.uFaceHidden, CAST[i].id).toBe(colour.uniforms.uFaceHidden);
    expect(sh.uniforms.uFaceOfPart, CAST[i].id).toBe(colour.uniforms.uFaceOfPart);
    expect(Object.keys(sh.uniforms).sort(), CAST[i].id).toEqual([...Object.keys(THREE.ShaderLib.depth.uniforms), 'uFaceHidden', 'uFaceOfPart'].sort());
  });
  expect(() => bodyDepthMaterial(new THREE.MeshPhysicalMaterial())).toThrow(/not a body material/);
});

test("the depth pass folds the model's face features as the colour pass does, after skinning, and changes nothing else", () => {
  const body = bodyMaterial(kitBodies().get('Casual3_Male')!, layeredStub()), depth = bodyDepthMaterial(body);
  const sh = depthCompiled(depth), v = sh.vertexShader;
  const at = (x: string): number => v.indexOf(x);
  expect(at('#include <skinning_vertex>')).toBeGreaterThan(0);
  expect(at(FOLD)).toBeGreaterThan(at('#include <skinning_vertex>'));
  expect(at('#include <project_vertex>')).toBeGreaterThan(at(FOLD));
  expect(compiled(body).vertexShader).toContain(FOLD); // the colour pass's own line
  // Three's depth shader and the fold, nothing more: no push, no normal, no other uniform.
  const declarations = `#include <common>

attribute float part;
uniform float uFaceOfPart[ 8 ];
uniform float uFaceHidden;`;
  const fold = `#include <skinning_vertex>

int bodyPart = clamp( int( part + 0.5 ), 0, 7 );
${FOLD}`;
  expect(v.split(declarations).length).toBe(2);
  expect(v.split(fold).length).toBe(2);
  expect(v.replace(declarations, '#include <common>').replace(fold, '#include <skinning_vertex>')).toBe(THREE.ShaderLib.depth.vertexShader);
  // On the body's own switch: setFaceHidden folds the face out of the shadow with it, a uniform, no new program.
  const version = depth.version;
  setFaceHidden(body, true);
  expect(sh.uniforms.uFaceHidden.value).toBe(1);
  setFaceHidden(body, false);
  expect(sh.uniforms.uFaceHidden.value).toBe(0);
  expect(depth.version).toBe(version);
  expect(depthCompiled(depth).vertexShader).toBe(v);
});

test('dressPerson gives each person the body depth material; it is freed with the body material, once', () => {
  const t = kitBodies().get('Worker_Male')!, maps = layeredStub();
  const person = makePerson(t, paletteFor(CAST[2].id)), mesh = figureOf(person);
  const body = dressPerson(person, t, maps), depth = mesh.customDepthMaterial as THREE.MeshDepthMaterial;
  expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
  expect(depth.customProgramCacheKey()).toBe(BODY_DEPTH_PROGRAM);
  expect(depthCompiled(depth).uniforms.uFaceHidden).toBe(compiled(body).uniforms.uFaceHidden);
  expect(t.mesh.customDepthMaterial).toBeUndefined(); // the template's is left as it was
  let freed = 0;
  depth.addEventListener('dispose', () => freed++);
  disposeBodyMaterial(person);
  expect(freed).toBe(1);
  expect(mesh.customDepthMaterial).toBeUndefined();
  disposeBodyMaterial(person);
  expect(freed).toBe(1);
});
