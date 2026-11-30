import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { applyHip, HUMAN_JOINTS } from '../../../src/render/human/rig';
import { HUMAN_ROLES, makeHuman, prepareHuman, setHumanLod, type HumanTemplate } from '../../../src/render/human/prepare';
import { BRAM, lod, parseGlb, skinOf } from './helpers';

// A human made ready to clone (Task 5): each LOD's primitives one mesh, with a role part, the blink and jaw deltas and
// the eye centres a shader moves the face with. Checked on Bram (public/humans/bram.glb, Task 2) against the GLB's own
// primitives, which a second parse keeps untouched (prepareHuman rebuilds the scene it is given).
//
// Measured in bind space (the geometry's own, before normaliseRig moves a bone: the rest pose does not move a vertex).

const LODS = ['lod0', 'lod1'] as const;
const BLINK_NEAR = 0.08; // a blinking vertex lies this near an eyeball's centre, metres (ruling R8)
const JAW_NEAR = 0.18; // a jaw vertex lies this near the Head bone, metres (ruling R8)
const MOVES = 1e-4; // a delta this long moves a vertex

const ATTRIBUTES = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'part', 'blinkDelta', 'jawDelta', 'eyeCentre'];

let reference: THREE.Object3D;
let template: HumanTemplate;

const roleOf = (m: THREE.SkinnedMesh): number => HUMAN_ROLES.indexOf((m.material as THREE.Material).name as (typeof HUMAN_ROLES)[number]);

/** A bone's bind (rest) world position, from the inverse of its inverse bind matrix. */
function bindPlace(mesh: THREE.SkinnedMesh, name: string): THREE.Vector3 {
  const i = mesh.skeleton.bones.findIndex((b) => b.name === name);
  if (i < 0) throw new Error(`no bone ${name}`);
  return new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert());
}

const vec = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, v: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(a, v);

/** The GLB's primitives of a LOD with each vertex's position and its blink and jaw (relative) morph, in order. */
function source(name: (typeof LODS)[number]): { part: number[]; position: THREE.Vector3[]; blink: THREE.Vector3[]; jaw: THREE.Vector3[]; triangles: number } {
  const out = { part: [] as number[], position: [] as THREE.Vector3[], blink: [] as THREE.Vector3[], jaw: [] as THREE.Vector3[], triangles: 0 };
  for (const m of lod(reference, name)) {
    const g = m.geometry, p = g.getAttribute('position');
    const targets = m.morphTargetDictionary ?? {};
    const morph = (target: string): THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null =>
      target in targets ? g.morphAttributes.position![targets[target]] : null;
    const blink = morph('blink'), jaw = morph('jaw');
    for (let v = 0; v < p.count; v++) {
      out.part.push(roleOf(m));
      out.position.push(vec(p, v));
      out.blink.push(blink ? vec(blink, v) : new THREE.Vector3());
      out.jaw.push(jaw ? vec(jaw, v) : new THREE.Vector3());
    }
    out.triangles += g.index!.count / 3;
  }
  return out;
}

beforeAll(async () => {
  reference = (await parseGlb(BRAM)).scene;
  reference.updateMatrixWorld(true);
  template = prepareHuman((await parseGlb(BRAM)).scene);
});

describe('the roles', () => {
  test('are the eight, in order, and every material the GLB names is one', () => {
    expect([...HUMAN_ROLES]).toEqual(['skin', 'hair', 'shirt', 'trousers', 'accent', 'features', 'eyes', 'spare']);
    for (const name of LODS) for (const m of lod(reference, name)) expect(roleOf(m), `${name} material ${(m.material as THREE.Material).name}`).toBeGreaterThanOrEqual(0);
  });
});

describe.each(LODS)('%s as one mesh', (name) => {
  const k = LODS.indexOf(name);

  test('is one skinned mesh on the template, with every attribute and no morph target', () => {
    const mesh = template.lods[k];
    expect(mesh.isSkinnedMesh).toBe(true);
    const g = mesh.geometry;
    for (const a of ATTRIBUTES) expect(g.getAttribute(a), `${name} ${a}`).toBeDefined();
    expect(g.getAttribute('part').itemSize).toBe(1);
    expect(g.getAttribute('part').array).toBeInstanceOf(Uint8Array);
    for (const a of ['blinkDelta', 'jawDelta', 'eyeCentre']) {
      expect(g.getAttribute(a).itemSize).toBe(3);
      expect(g.getAttribute(a).array).toBeInstanceOf(Float32Array);
    }
    expect(Object.keys(g.morphAttributes)).toEqual([]);
    expect(mesh.morphTargetInfluences).toBeUndefined();
    expect(mesh.morphTargetDictionary).toBeUndefined();
    expect(g.index).not.toBeNull();
    expect(template.root.getObjectByName(name)).toBe(mesh);
  });

  test('has as many vertices and triangles as the GLB\'s primitives together, with the GLB\'s own normals and UVs', () => {
    const g = template.lods[k].geometry, s = source(name);
    expect(g.getAttribute('position').count).toBe(s.position.length);
    expect(g.index!.count / 3).toBe(s.triangles);
    const n = g.getAttribute('normal'), uv = g.getAttribute('uv');
    // Normals and UVs sampled by primitive offset.
    let offset = 0;
    for (const m of lod(reference, name)) {
      const gn = m.geometry.getAttribute('normal'), guv = m.geometry.getAttribute('uv');
      for (let v = 0; v < gn.count; v += 5) {
        expect(n.getX(offset + v)).toBe(gn.getX(v));
        expect(n.getY(offset + v)).toBe(gn.getY(v));
        expect(n.getZ(offset + v)).toBe(gn.getZ(v));
        expect(uv.getX(offset + v)).toBe(guv.getX(v));
        expect(uv.getY(offset + v)).toBe(guv.getY(v));
      }
      offset += gn.count;
    }
  });

  test('gives each vertex the index of its material\'s role in HUMAN_ROLES', () => {
    const part = template.lods[k].geometry.getAttribute('part'), s = source(name);
    const seen = new Set<number>();
    for (let v = 0; v < part.count; v++) {
      expect(part.getX(v)).toBeLessThan(8);
      expect(part.getX(v)).toBe(s.part[v]);
      seen.add(part.getX(v));
    }
    // skin, hair, shirt, trousers, accent, features and eyes: the seven the GLB names, never `spare`.
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  test('holds the blink and jaw morph targets as per-vertex deltas (a jaw only on the near LOD)', () => {
    const g = template.lods[k].geometry, s = source(name);
    const blink = g.getAttribute('blinkDelta'), jaw = g.getAttribute('jawDelta');
    let moving = 0;
    for (let v = 0; v < blink.count; v++) {
      const b = vec(blink, v), j = vec(jaw, v);
      expect(b.distanceTo(s.blink[v])).toBe(0);
      expect(j.distanceTo(k === 0 ? s.jaw[v] : new THREE.Vector3())).toBe(0);
      if (b.length() > MOVES) moving++;
    }
    expect(moving, `${name} vertices a blink moves`).toBeGreaterThan(0);
  });

  test('keeps every blinking vertex within 0.08 m of an eyeball\'s centre (the nearer, for a lid that is not an eye)', () => {
    const g = template.lods[k].geometry, blink = g.getAttribute('blinkDelta'), p = g.getAttribute('position'), c = g.getAttribute('eyeCentre');
    const part = g.getAttribute('part');
    const eyes = new Map<number, THREE.Vector3>(); // side (sign of x) to centroid
    for (let v = 0; v < p.count; v++) if (part.getX(v) === HUMAN_ROLES.indexOf('eyes')) eyes.set(Math.sign(p.getX(v)), vec(c, v));
    expect(eyes.size).toBe(2);
    let worst = 0;
    for (let v = 0; v < p.count; v++) {
      if (vec(blink, v).length() <= MOVES) continue;
      const here = vec(p, v);
      worst = Math.max(worst, Math.min(...[...eyes.values()].map((e) => e.distanceTo(here))));
    }
    expect(worst).toBeLessThanOrEqual(BLINK_NEAR);
  });

  test('keeps every jaw vertex below the eyes and within 0.18 m of the Head bone', () => {
    const mesh = template.lods[k], g = mesh.geometry, jaw = g.getAttribute('jawDelta'), p = g.getAttribute('position');
    const part = g.getAttribute('part');
    const head = bindPlace(mesh, 'Head');
    let eyeY = 0, n = 0;
    for (let v = 0; v < p.count; v++) if (part.getX(v) === HUMAN_ROLES.indexOf('eyes')) { eyeY += p.getY(v); n++; }
    eyeY /= n;
    let moving = 0, worst = 0;
    for (let v = 0; v < p.count; v++) {
      if (vec(jaw, v).length() <= MOVES) continue;
      moving++;
      const here = vec(p, v);
      expect(here.y, `jaw vertex ${v} y`).toBeLessThan(eyeY);
      worst = Math.max(worst, here.distanceTo(head));
    }
    if (k === 0) {
      expect(moving, 'vertices the jaw moves').toBeGreaterThan(0);
      expect(worst).toBeLessThanOrEqual(JAW_NEAR);
    } else {
      expect(moving, 'LOD1 jaw is all zero: far people do not talk').toBe(0);
    }
  });

  test('holds each eyeball\'s centroid on its eye vertices (left and right by the sign of x) and zero elsewhere', () => {
    const g = template.lods[k].geometry, p = g.getAttribute('position'), c = g.getAttribute('eyeCentre'), part = g.getAttribute('part');
    const sum = new Map<number, THREE.Vector3>(), count = new Map<number, number>();
    for (let v = 0; v < p.count; v++) {
      if (part.getX(v) !== HUMAN_ROLES.indexOf('eyes')) continue;
      const side = Math.sign(p.getX(v));
      sum.set(side, (sum.get(side) ?? new THREE.Vector3()).add(vec(p, v)));
      count.set(side, (count.get(side) ?? 0) + 1);
    }
    expect([...sum.keys()].sort()).toEqual([-1, 1]);
    for (let v = 0; v < p.count; v++) {
      const here = vec(c, v);
      if (part.getX(v) !== HUMAN_ROLES.indexOf('eyes')) { expect(here.length(), `vertex ${v} off the eyes`).toBe(0); continue; }
      const side = Math.sign(p.getX(v));
      const want = sum.get(side)!.clone().divideScalar(count.get(side)!);
      expect(here.distanceTo(want), `eye vertex ${v}`).toBeLessThan(1e-6);
      expect(Math.sign(here.x), 'the centroid is on its vertex\'s side').toBe(side);
    }
  });
});

describe('the rest pose', () => {
  test('of the merged LOD0 is the GLB\'s, within 1e-5 m, on every vertex (the rig normalised, the hip applied)', async () => {
    const fresh = prepareHuman((await parseGlb(BRAM)).scene);
    applyHip(fresh.rig);
    fresh.root.updateMatrixWorld(true);
    const want = skinOf(lod(reference, 'lod0')), got = skinOf([fresh.lods[0]]);
    expect(got.count).toBe(want.count);
    expect(got.count).toBeGreaterThanOrEqual(500);
    const a = want.pose(new Float32Array(3 * want.count)), b = got.pose(new Float32Array(3 * got.count));
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    expect(worst).toBeLessThan(1e-5);
  });

  test('is the GLB\'s on a clone too', async () => {
    const fresh = prepareHuman((await parseGlb(BRAM)).scene);
    const one = makeHuman(fresh);
    applyHip(one.rig);
    one.person.updateMatrixWorld(true);
    const want = skinOf(lod(reference, 'lod0')), got = skinOf([one.lods[0]]);
    const a = want.pose(new Float32Array(3 * want.count)), b = got.pose(new Float32Array(3 * got.count));
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    expect(worst).toBeLessThan(1e-5);
  });
});

describe('makeHuman', () => {
  test('clones a person of its own bones, sharing the template\'s geometry', () => {
    const one = makeHuman(template), two = makeHuman(template);
    expect(one.person).not.toBe(template.root);
    expect(one.person).not.toBe(two.person);
    for (let k = 0; k < 2; k++) {
      expect(one.lods[k]).not.toBe(template.lods[k]);
      expect(one.lods[k].geometry).toBe(template.lods[k].geometry);
      expect(two.lods[k].geometry).toBe(template.lods[k].geometry);
      expect(one.lods[k].skeleton.bones.length).toBe(23);
      one.lods[k].skeleton.bones.forEach((b, i) => {
        expect(b).not.toBe(template.lods[k].skeleton.bones[i]);
        expect(b).not.toBe(two.lods[k].skeleton.bones[i]);
      });
      expect(one.person.getObjectByName(LODS[k])).toBe(one.lods[k]);
    }
  });

  test('gives each person a rig of its own: its bones, the template\'s hip height and contact points', () => {
    const one = makeHuman(template);
    expect(one.rig).not.toBe(template.rig);
    expect(one.rig.root).toBe(one.person);
    expect(one.rig.hipHeight).toBe(template.rig.hipHeight);
    expect([...one.rig.bones.keys()]).toEqual([...HUMAN_JOINTS]);
    for (const [joint, b] of one.rig.bones) {
      expect(b).not.toBe(template.rig.bones.get(joint));
      expect(b.name).toBe(template.rig.bones.get(joint)!.name);
      expect(one.lods[0].skeleton.bones).toContain(b);
      expect(one.lods[1].skeleton.bones).toContain(b);
    }
    expect(one.rig.feet.length).toBe(2);
    one.rig.feet.forEach((f, i) => {
      const t = template.rig.feet[i];
      expect(f.foot).toBe(one.rig.bones.get(t.foot.name));
      expect(f.lower).toBe(one.rig.bones.get(t.lower.name));
      expect(f.upper).toBe(one.rig.bones.get(t.upper.name));
      expect(f.contacts).toEqual(t.contacts);
      expect(f.heel).toEqual(t.heel);
    });
    expect(one.rig.body.length).toBe(template.rig.body.length);
    one.rig.body.forEach((c, i) => {
      expect(c.bone).toBe(one.rig.bones.get(template.rig.body[i].bone.name));
      expect(c.points).toEqual(template.rig.body[i].points);
    });
  });

  test('moving one person moves no other', () => {
    const one = makeHuman(template), two = makeHuman(template);
    const was = two.rig.bones.get('Head')!.position.clone();
    one.rig.bones.get('Head')!.position.y += 1;
    expect(two.rig.bones.get('Head')!.position.equals(was)).toBe(true);
    expect(template.rig.bones.get('Head')!.position.equals(was)).toBe(true);
  });
});

describe('setHumanLod', () => {
  test('shows one LOD and hides the other', () => {
    const one = makeHuman(template);
    setHumanLod(one.lods, 1);
    expect(one.lods[0].visible).toBe(false);
    expect(one.lods[1].visible).toBe(true);
    setHumanLod(one.lods, 0);
    expect(one.lods[0].visible).toBe(true);
    expect(one.lods[1].visible).toBe(false);
  });
});
