import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { PROBE_GLSL } from '../../../src/render/figure/probe';
import { expect, test } from 'vitest';
import { KIT_PATH } from '../../../scripts/bakeKit';
import { BODY_IDS, type BodyId } from '../../../src/people/bodies';
import { CAST, paletteFor } from '../../../src/people/cast';
import { PART_ROLE, disposePerson, makePerson, type BodyTemplate, type CharacterKit } from '../../../src/render/characters';
import * as bodyModule from '../../../src/render/figure/bodyMaterial';
import { SCREEN_DOOR_GLSL } from '../../../src/render/figure/screenDoor';
import {
  BODY_DEPTH_PROGRAM, BODY_PROGRAM, FACE_PARTS, ROLE_INDEX, ROLE_LOOK, TERMINATOR_K, bodyDepthMaterial, bodyFrame, bodyMaterial,
  disposeBodyMaterial, dressPerson, faceTable, roleTable, setFaceHidden, type RoleLook,
} from '../../../src/render/figure/bodyMaterial';
import { PAGE_GLOW_KEY } from '../../../src/render/gfx/pageGlow';
import { DISPLAY_HOLD_KEY } from '../../../src/render/gfx/unlit';
import { decodeKit } from '../../../src/render/kitFile';
import { PeopleView } from '../../../src/render/people';
import { HIGH, LOW, tell } from '../drawCost';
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

test('body materials follow the dye roles except that the painted boots take leather relief', () => {
  expect(ROLE_INDEX).toEqual({ skin: 0, hair: 1, shirt: 2, trousers: 3, accent: 4, features: 5, keep: 6 });
  for (const [id, t] of kitBodies()) {
    const table = roleTable(t.parts);
    expect(table).toBeInstanceOf(Float32Array);
    expect(table.length).toBe(8);
    t.parts.forEach((p, i) => expect(table[i], `${id} ${p}`).toBe(ROLE_INDEX[p === 'Leather' ? 'accent' : PART_ROLE[p] ?? 'keep']));
    expect(table[t.parts.indexOf('Leather')], id).toBe(ROLE_INDEX.accent);
    expect(PART_ROLE.Leather).toBe('keep'); // preserve the welt, laces and sole colours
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

test('nineteen people share one program', () => {
  const maps = layeredStub(), [a, b] = [bodyMaterial(kitBodies().get('Chef_Female')!, maps), bodyMaterial(kitBodies().get('Worker_Male')!, maps)];
  expect(a.customProgramCacheKey()).toBe(BODY_PROGRAM); expect(b.customProgramCacheKey()).toBe(BODY_PROGRAM);
  const [sa, sb] = [compiled(a), compiled(b)]; // onBeforeCompile run on copies of three's physical shaders
  expect(sa.vertexShader).toBe(sb.vertexShader); expect(sa.fragmentShader).toBe(sb.fragmentShader);
  expect(sa.uniforms.uRoleOfPart).not.toBe(sb.uniforms.uRoleOfPart); // each its own table
  expect(sa.uniforms.uAttireMap).toBe(maps.map); // the shared holder: a paint landing reaches everyone

  // The whole cast: one key, one text, no defines of its own; per-person data in uniforms of its own, the maps shared.
  const people = CAST.map((d) => bodyMaterial(kitBodies().get(d.body)!, maps));
  expect(people.length).toBe(19);
  const shaders = people.map(compiled);
  expect(new Set(people.map((m) => m.customProgramCacheKey()))).toEqual(new Set([BODY_PROGRAM]));
  expect(new Set(shaders.map((s) => s.vertexShader)).size).toBe(1);
  expect(new Set(shaders.map((s) => s.fragmentShader)).size).toBe(1);
  expect(new Set(people.map((m) => m.onBeforeCompile.toString())).size).toBe(1);
  for (const m of people) expect(m.defines).toEqual(new THREE.MeshPhysicalMaterial().defines);
  for (const name of ['uRoleOfPart', 'uFaceOfPart', 'uFrame', 'uFaceHidden']) {
    expect(new Set(shaders.map((s) => s.uniforms[name])).size, name).toBe(19);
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
/** The vertex chunk it puts three's own text in place of, with one line changed (the terminator test below). */
const REPLACED_VERTEX = ['#include <shadowmap_vertex>'];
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
  for (const chunk of REPLACED_VERTEX) {
    expect(src.vertexShader.split(chunk).length, chunk).toBe(2);
    expect(out.vertexShader, chunk).not.toContain(chunk);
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
    const replaced = which === 'vertexShader' ? REPLACED_VERTEX : REPLACED;
    expect(includes(out[which])).toEqual(includes(src[which]).filter((c) => !replaced.includes(c)));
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
  expect(v).toContain('vHem = hem * 0.2;');
  expect(main).toContain('float hemPixel = fwidth( vHem );');
  expect(main.indexOf('fwidth( vHem )')).toBeLessThan(main.indexOf('discard;'));
  expect(main).toContain('1.0 - smoothstep( 0.003, 0.022, hemPixel )');
});

test('folds follow the bind pose and fade at a distance without an extra map', () => {
  const { vertexShader: v, fragmentShader: f } = compiled(bodyMaterial(kitBodies().get('Chef_Female')!, layeredStub()));
  expect(v).toContain('vDrape = vec4( 0.0, 0.0, 0.0, 1.0 );');
  expect(v).toContain('if ( vRole == 2.0 || vRole == 3.0 )');
  expect(v.indexOf('vDrape.xy =')).toBeGreaterThan(v.indexOf('float x = abs( position.x )'));
  expect(v.indexOf('vDrape.xy =')).toBeLessThan(v.indexOf('#include <skinning_vertex>'));
  expect(f).toContain('vec3 panelPixel = fwidth( vDrape.xyw );');
  expect(f.indexOf('fwidth( vDrape.xyw )')).toBeLessThan(f.indexOf('discard;'));
  expect(f).toContain('panelPixel.xy ) ) * abs( vDrape.z )');
  expect(f).toContain('bodyMapN.y += sign( vDrape.z )');
  expect(f).toContain('float worn = exposed');
  expect(f.match(/\btexture\w*\s*\(/g)).toHaveLength(3);
});

test('groom coordinates follow the full length of each lock, including the mirrored nape and whiskers', () => {
  let whiskers = 0;
  for (const [id, t] of kitBodies()) {
    const g = t.mesh.geometry, p = g.getAttribute('position'), part = g.getAttribute('part'), index = g.index!;
    const groom = g.getAttribute('groom');
    expect(groom.array, id).toBeInstanceOf(Uint8Array);
    expect(groom.count, id).toBe(p.count);
    expect(groom.itemSize, id).toBe(3);
    let invalid = 0, jump = 0, chin = 0, scalp = 0;
    for (let i = 0; i < p.count; i++) {
      const role = t.parts[part.getX(i)];
      const u = groom.getX(i), v = groom.getY(i), shade = groom.getZ(i);
      if (role === 'Hair') {
        if (!u || !v || v === 255) invalid++;
        if (p.getY(i) < 2.45 && p.getZ(i) > 0.4 && Math.abs(p.getX(i)) < 0.19) {
          // Split from the centre of the lip. A curl that hangs in front
          // of a cheek must retain its own path instead.
          if (id === 'Chef_Male' || id === 'OldClassy_Male') {
            if (v !== 1 + Math.round(84 * Math.abs(p.getX(i)))) invalid++;
            whiskers++;
          }
        }
      } else if (u || v || (role !== 'Skin' && shade)) invalid++;
      if (role === 'Skin' && p.getY(i) > 2.6 && shade > 0) scalp++;
      if (role === 'Skin' && p.getY(i) < 2.18 && shade > 80) chin++;
      if (shade > 204) invalid++; // avoid the seam near zero in the shared channel
    }
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
      jump = Math.max(jump, Math.abs(groom.getY(a) - groom.getY(b)));
    }
    expect(invalid, id).toBe(0);
    expect(jump, id).toBeLessThanOrEqual(16);
    expect(chin, id).toBeGreaterThan(0);
    expect(scalp > 0, id).toBe(t.parts.includes('Hair'));
  }
  expect(whiskers).toBeGreaterThan(100);
});

test('hair uses the filtered strands and tangent frame already available to the body', () => {
  const { vertexShader: v, fragmentShader: f } = compiled(bodyMaterial(kitBodies().get('OldClassy_Male')!, layeredStub()));
  expect(v).toContain('attribute vec3 groom;');
  expect(v).toContain('( groom.x - 128.0 ) / 600.0, ( groom.y - 1.0 ) / 84.0');
  expect(v).toContain('vDrape.w -= groom.z * ( 1.0 / 255.0 )');
  expect(f).toContain('hairMask * root');
  expect(f).toContain('float hairLight = hairMask * vDrape.w;');
  expect(f).toContain(`float hairMask = float( bodyRole == ${ROLE_INDEX.hair} )`);
  expect(f).toContain('vec3 lockSlope = bodyB * bodyS;');
  expect(f).toContain('abs( bodyGx.x ) + abs( bodyGy.x )');
  expect(f).toContain('hairMask > 0.0 && fibrePixel < 0.5');
  expect(f).toContain('smoothstep( 0.15, 0.5, fibrePixel )');
  expect(f).toContain('lockSlope * inversesqrt( max( slope2, 0.004 ) )');
  expect(f).toContain('hairLight * vDrape.w * min( 1.0, 250.0 * slope2 )');
  expect(f).toContain('dot( lockAxis, skyHalf )');
  expect(f).toContain('0.62 + 0.38 * figureUp');
  expect(f.match(/\btexture\w*\s*\(/g)).toHaveLength(3);
});

test('the light reaching the boots follows height above the floor, including through a pitch or lifted step', () => {
  const { fragmentShader: f } = compiled(bodyMaterial(kitBodies().get('Casual_Male')!, layeredStub()));
  expect(f).toContain('cameraPosition.y - dot( vViewPosition, viewMatrix[1].xyz )');
  expect(f).toContain('smoothstep( 0.028, 0.195, abs( floorHeight ) )');
  expect(f).toContain('reflectedLight.indirectDiffuse *= 1.0 - nearFloor');
  expect(f).toContain('float thinSkin = 0.54 * flush');
  // vViewPosition points back from the vertex to the camera in view space.
  const cam = new THREE.PerspectiveCamera();
  for (const pitch of [-1, 0, 1]) {
    cam.position.set(1, 1.6, 3);
    cam.rotation.set(pitch, 0.34, -0.21);
    cam.updateMatrixWorld();
    const view = cam.matrixWorldInverse;
    const up = new THREE.Vector3().setFromMatrixColumn(view, 1);
    for (const y of [0.02, 0.1, 0.25, 1.8]) {
      const towards = new THREE.Vector3(2, y, -4).applyMatrix4(view).negate();
      expect(cam.position.y - towards.dot(up)).toBeCloseTo(y, 10);
    }
  }
});

test('the narrow hair reflection reuses the shadowed sun, never the torch or lantern', () => {
  // At the end of the light loop, directLight holds the last punctual or directional light.
  // Revisit that assumption on upgrading three, even if the body shader text stays unchanged.
  const lights = THREE.ShaderChunk.lights_fragment_begin;
  const sun = lights.indexOf('getDirectionalLightInfo( directionalLight, directLight );');
  expect(sun).toBeGreaterThan(0);
  expect(lights.slice(sun)).toMatch(/directLight\.color \*= .*getShadow\(/);
  expect(lights.slice(sun + 1)).not.toMatch(/get\w+LightInfo\(/);
  const f = compiled(bodyMaterial(kitBodies().get('OldClassy_Male')!, layeredStub())).fragmentShader;
  const band = f.slice(f.indexOf('vec3 lockSlope ='), f.indexOf('vec3 totalDiffuse ='));
  expect(band).toContain('#if NUM_DIR_LIGHTS == 1 && defined( RE_Direct )');
  expect(band).toContain('dot( lockAxis, geometryViewDir + directLight.direction )');
  expect(band).toContain('max( 0.0, dot( normal, directLight.direction ) )');
  expect(band).toContain('strand * strand');
  expect(band).toContain('* directLight.color;');
  expect(band).toContain('* irradiance;');
  expect(band).not.toMatch(/directionalLights\[|emissive|texture|normal\.y|directSpecular \*=/);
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
  expect(ga.getAttribute('hem')).toBe(gb.getAttribute('hem'));
  expect(t.mesh.geometry.hasAttribute('hem')).toBe(false);
  expect(ga.getAttribute('color')).not.toBe(gb.getAttribute('color')); // each person's colours, as makePerson painted them
  expect(compiled(da).uniforms.uRoleOfPart.value).toEqual(roleTable(t.parts));
  const skin = ga.getAttribute('part').array.indexOf(t.parts.indexOf('Skin'));
  for (const [material, g] of [[da, ga], [db, gb]] as const) {
    const tint = new THREE.Vector3().fromBufferAttribute(g.getAttribute('color'), skin);
    expect(compiled(material).uniforms.uScalp.value).toEqual(tint);
  }
  expect(() => dressPerson(new THREE.Group(), t, maps)).toThrow();
});

test('hems are a single byte for each vertex, on cloth openings only, including short and long sleeves', () => {
  for (const [id, t] of kitBodies()) {
    const root = makePerson(t, paletteFor(CAST[0].id));
    dressPerson(root, t, layeredStub());
    const g = figureOf(root).geometry, part = g.getAttribute('part'), p = g.getAttribute('position');
    const hem = g.getAttribute('hem'), roles = roleTable(t.parts), { cx, km } = bodyFrame(t);
    expect(hem.normalized).toBe(true);
    expect(hem.array).toBeInstanceOf(Uint8Array);
    expect(hem.array.length).toBe(p.count);
    let panel = 0, edge = 0, sleeve = 0, untouched = true;
    for (let i = 0; i < p.count; i++) {
      const role = roles[part.getX(i)], d = hem.getX(i);
      if (role !== ROLE_INDEX.shirt && role !== ROLE_INDEX.trousers) {
        if (d !== 1) untouched = false;
      } else if (d === 0) {
        edge++;
        if (role === ROLE_INDEX.shirt && Math.abs(p.getX(i) - cx) * km > 0.25) sleeve++;
      } else if (d > 0.25) panel++;
    }
    expect(untouched, id).toBe(true);
    expect(edge, id).toBeGreaterThan(30);
    expect(panel, id).toBeGreaterThan(100);
    if (id === 'Worker_Male' || id === 'Chef_Female') expect(sleeve, id).toBeGreaterThan(10);
    // The worker's vest is the same cloth as his shirt. Split normals where they meet must not draw a second collar.
    if (id === 'Worker_Male') expect(edge).toBe(104);
    disposeBodyMaterial(root);
    disposePerson(root);
  }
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
  expect(materials).toHaveLength(19);
  view.dispose();
  expect(materials.map((n) => n())).toEqual(materials.map(() => 1));
  view.dispose(); // again: nothing more
  expect(materials.map((n) => n())).toEqual(materials.map(() => 1));
  expect(texturesFreed).toBe(0);
  expect(template()).toBe(0);
});

// ---- The sun's shadow where a face turns from it (the terminator mini-lane) ------------------------------------------

/** three's directional normal-offset line in shadowmap_vertex: the one line of the chunk the body's text changes. */
const THREE_DIR_LINE = 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );';
/** The body's: the same offset times bodyTerminator, the [ i ] of each array on the line, as three's loop unrolling needs. */
const BODY_DIR_LINE =
  'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * ( directionalLightShadows[ i ].shadowNormalBias * bodyTerminator( shadowWorldNormal, directionalShadowMatrix[ i ] ) ), 0 );';
/** The scale: 1 where the surface faces the sun, 1 + uTermK where it turns side-on or away; the sun's way from the depth row. */
const BODY_TERMINATOR = [
  'float bodyTerminator( vec3 n, mat4 shadowMatrix ) {',
  '\tvec3 toSun = - normalize( vec3( shadowMatrix[ 0 ].z, shadowMatrix[ 1 ].z, shadowMatrix[ 2 ].z ) );',
  '\treturn 1.0 + uTermK * ( 1.0 - saturate( dot( n, toSun ) ) );',
  '}',
].join('\n');

/** three's WebGLProgram unrolling (r187, unrollLoops), after its light counts are put in: the text a GPU is given. */
function unrolled(glsl: string, dirShadows: number, pointShadows: number, spotCoords: number): string {
  const counted = glsl
    .replace(/NUM_DIR_LIGHT_SHADOWS/g, String(dirShadows))
    .replace(/NUM_POINT_LIGHT_SHADOWS/g, String(pointShadows))
    .replace(/NUM_SPOT_LIGHT_COORDS/g, String(spotCoords));
  const pattern = /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;
  return counted.replace(pattern, (_, start: string, end: string, snippet: string) => {
    let out = '';
    for (let i = Number(start); i < Number(end); i++) out += snippet.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, String(i));
    return out;
  });
}

test("the body's sun shadow is looked up further out along the normal as the surface turns from the sun; three's point and spot lines are untouched", () => {
  const chunk = THREE.ShaderChunk.shadowmap_vertex;
  expect(chunk.split(THREE_DIR_LINE).length).toBe(2); // three's line, there once
  const v = compiled(bodyMaterial(kitBodies().get('Casual_Male')!, layeredStub())).vertexShader;
  // three's chunk in place of its include, byte for byte but the one directional line.
  const want = chunk.replace(THREE_DIR_LINE, BODY_DIR_LINE);
  expect(v).not.toContain('#include <shadowmap_vertex>');
  expect(v).toContain(want);
  expect(v).not.toContain(THREE_DIR_LINE);
  const was = chunk.split('\n'), now = want.split('\n');
  expect(now.length).toBe(was.length);
  expect(now.filter((line, i) => line !== was[i])).toEqual([was.find((l) => l.includes(THREE_DIR_LINE))!.replace(THREE_DIR_LINE, BODY_DIR_LINE)]);
  // The point and spot offsets (the fire, the lantern) are three's own lines, each there once.
  for (const name of ['pointLightShadows[ i ].shadowNormalBias', 'spotLightShadows[ i ].shadowNormalBias']) {
    const line = was.find((l) => l.includes(name))!;
    expect(line, name).toBeDefined();
    expect(v.split(line).length, name).toBe(2);
  }
  // The scale, declared after three's common (saturate) with its uniform, before main; nothing else reads uTermK.
  expect(v).toContain(BODY_TERMINATOR);
  const at = (x: string): number => v.indexOf(x);
  expect(at('uniform float uTermK;')).toBeGreaterThan(at('#include <common>'));
  expect(at(BODY_TERMINATOR)).toBeGreaterThan(at('uniform float uTermK;'));
  expect(at(BODY_TERMINATOR)).toBeLessThan(at('void main()'));
  expect(v.split('uTermK').length - 1).toBe(2); // declared, and read in the scale
  // Unrolled as three unrolls it (one sun's shadow, the fire's point shadow, one spot): every directional lookup the
  // sun's own row, no [ i ] left, and the point and spot lines as three's unroll them.
  const u = unrolled(want, 1, 1, 1), plain = unrolled(chunk, 1, 1, 1);
  expect(u).not.toMatch(/\[\s*i\s*\]/);
  expect(u).toContain('directionalLightShadows[ 0 ].shadowNormalBias * bodyTerminator( shadowWorldNormal, directionalShadowMatrix[ 0 ] )');
  for (const name of ['pointLightShadows[ 0 ].shadowNormalBias', 'spotLightShadows[ 0 ].shadowNormalBias']) {
    const line = plain.split('\n').find((l) => l.includes(name))!;
    expect(u.split(line).length, name).toBe(2);
  }
});

test("the way to the sun is minus the shadow matrix's depth row, at noon, low in the dusk, and under the moon", () => {
  // The run's sun as the scene makes it: an orthographic box 120 m across, its target on the ground, the light along the way.
  const ways: [number, number, number][] = [[0.26, 0.93, -0.25], [-0.47, 0.82, 0.33], [0.97, 0.12, 0.2], [-0.3, 0.17, -0.94], [0, 1, 0.001]];
  for (const w of ways) {
    const sun = new THREE.DirectionalLight(), box = sun.shadow.camera;
    Object.assign(box, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 260 });
    box.updateProjectionMatrix();
    const toSun = new THREE.Vector3(...w).normalize();
    sun.target.position.set(3.2, 0, -7.5);
    sun.position.copy(sun.target.position).addScaledVector(toSun, 140);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    // GLSL's mat4 is column-major as three's elements: shadowMatrix[ c ].z is elements[ 4c + 2 ], the depth row.
    const e = sun.shadow.matrix.elements, found = new THREE.Vector3(e[2], e[6], e[10]).normalize().negate();
    expect(found.distanceTo(toSun), w.join()).toBeLessThan(1e-9);
    // The scale as bodyTerminator takes it: 1 facing the sun (three's own offset), 1 + K side-on and turned away.
    const scale = (n: THREE.Vector3): number => 1 + TERMINATOR_K * (1 - THREE.MathUtils.clamp(n.dot(found), 0, 1));
    expect(scale(toSun)).toBeCloseTo(1, 12);
    expect(scale(toSun.clone().negate())).toBeCloseTo(1 + TERMINATOR_K, 12);
    const side = new THREE.Vector3(0, 1, 0).cross(toSun);
    if (side.lengthSq() > 1e-6) expect(scale(side.normalize())).toBeCloseTo(1 + TERMINATOR_K, 9);
  }
});

test("TERMINATOR_K is every body's uTermK, one holder set once; graphics values change neither the program nor its text", () => {
  expect(Number.isFinite(TERMINATOR_K)).toBe(true);
  expect(TERMINATOR_K).toBeGreaterThan(0);
  // Nothing sets it after: the module exports the value and no setter.
  expect(Object.keys(bodyModule).filter((k) => /term/i.test(k))).toEqual(['TERMINATOR_K']);
  const maps = layeredStub(), people = CAST.map((d) => bodyMaterial(kitBodies().get(d.body)!, maps)), shaders = people.map(compiled);
  expect(new Set(shaders.map((s) => s.uniforms.uTermK)).size).toBe(1);
  expect(shaders[0].uniforms.uTermK.value).toBe(TERMINATOR_K);
  // Two views, one told High's values and one Low's: their bodies share the one key, the one text and the one holder.
  const k = committedKit(), high = new PeopleView(), low = new PeopleView();
  high.setKit(k);
  low.setKit(k);
  tell(high, HIGH);
  tell(low, LOW);
  const bodyOf = (v: PeopleView, id: string): THREE.MeshPhysicalMaterial => figureOf(v.figure(id as (typeof CAST)[number]['id'])!.root).material as THREE.MeshPhysicalMaterial;
  const [a, b] = [bodyOf(high, CAST[0].id), bodyOf(low, CAST[5].id)];
  const versions = [a.version, b.version];
  const [sa, sb] = [compiled(a), compiled(b)];
  expect(a.customProgramCacheKey()).toBe(BODY_PROGRAM);
  expect(b.customProgramCacheKey()).toBe(BODY_PROGRAM);
  expect(sa.vertexShader).toBe(sb.vertexShader);
  expect(sa.fragmentShader).toBe(sb.fragmentShader);
  expect(sa.uniforms.uTermK).toBe(sb.uniforms.uTermK);
  expect(sa.uniforms.uTermK).toBe(shaders[0].uniforms.uTermK);
  // Told the other's values: no text, no key, no version, no value changes.
  tell(high, LOW);
  tell(low, HIGH);
  expect(compiled(a).vertexShader).toBe(sa.vertexShader);
  expect(compiled(b).fragmentShader).toBe(sb.fragmentShader);
  expect([a.version, b.version]).toEqual(versions);
  expect(sa.uniforms.uTermK.value).toBe(TERMINATOR_K);
  high.dispose();
  low.dispose();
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

test("nineteen people's depth materials share one program, keyed apart, each folding with its own body's switch", () => {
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

/** The body program with tailored folds, garment edges, strand highlights and skin lighting (Casual_Male, three r187). */
const BODY_TEXT_HASH = {
  vertex: 'e23201e727c8c9d0d8f7d1eba7989b01756db8d71f6370ec3924a03a9fe9a92d',
  fragment: '2432f9943584e52a9e7d9e3926482fa036088b7347615b7e33576c0fd0c72656',
} as const;

test("the tailored body shader stays stable apart from the chase fade and light probe", () => {
  expect(THREE.REVISION).toBe('187');
  const s = compiled(bodyMaterial(kitBodies().get('Casual_Male')!, layeredStub()));
  const hash = (t: string): string => createHash('sha256').update(t).digest('hex');
  expect(hash(s.vertexShader)).toBe(BODY_TEXT_HASH.vertex);
  const fade = `// Only a short chase arm fades the player. Keep the face's pixels and opaque depth.
if ( opacity < 1.0 && opacity < faceDoor( gl_FragCoord.xy ) ) discard;
`;
  expect(s.fragmentShader).toContain(fade);
  expect(s.fragmentShader).toContain(SCREEN_DOOR_GLSL);
  expect(s.fragmentShader).toContain(PROBE_GLSL);
  const stock = s.fragmentShader.replace('uniform vec4 personLight;\nuniform float uFigureDay;\n', '').replace('\n' + PROBE_GLSL, '');
  expect(hash(stock.replace(SCREEN_DOOR_GLSL + '\n', '').replace(fade, ''))).toBe(BODY_TEXT_HASH.fragment);
});
