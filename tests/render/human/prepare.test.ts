import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { applyHip, HUMAN_JOINTS } from '../../../src/render/human/rig';
import { HUMAN_CARDS, HUMAN_ROLES, makeHuman, prepareHuman, setHumanLod, type HumanTemplate } from '../../../src/render/human/prepare';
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

// ---- Hems and cards (Task 6, ruling R23) ----------------------------------------------------------------------------
// aHem: metres from a vertex to the nearest hem of its own part (a hem, a cuff, a collar, a hairline), the look's cloth
// and hair read it: an open edge, or one where the cloth turns back inside (MakeHuman's cuffs and collars). The prepared
// mesh is not welded, so a UV seam is an edge one triangle uses in the index: the edges are found on the positions
// welded, and a seam is not a hem. aCard: which card of the features part a vertex
// is on (the brows and the lash lines are alpha cards in MakeHuman, which the look cuts out by UV, and the brow's UVs and
// the lashes' overlap: they are two textures).

/** Each vertex's id among the vertices of its part at its exact place (the topology a seam does not split). */
function welded(g: THREE.BufferGeometry): Int32Array {
  const p = g.getAttribute('position'), part = g.getAttribute('part'), ids = new Map<string, number>(), out = new Int32Array(p.count);
  for (let v = 0; v < p.count; v++) {
    const key = `${part.getX(v)} ${p.getX(v)} ${p.getY(v)} ${p.getZ(v)}`;
    if (!ids.has(key)) ids.set(key, v);
    out[v] = ids.get(key)!;
  }
  return out;
}

/**
 * The edges one triangle alone uses, as `a b` (a < b) of `id` (welded ids, or the vertices themselves); with `turned`,
 * also those two triangles use whose faces point more than 134 degrees apart (the cloth turned back).
 */
function openEdges(g: THREE.BufferGeometry, id: (v: number) => number, turned = false): Set<string> {
  const p = g.getAttribute('position'), index = g.index!, faces = new Map<string, THREE.Vector3[]>();
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((e) => new THREE.Vector3().fromBufferAttribute(p, index.getX(i + e)));
    const normal = b.sub(a).cross(c.sub(a)).normalize();
    for (let e = 0; e < 3; e++) {
      const x = id(index.getX(i + e)), y = id(index.getX(i + ((e + 1) % 3)));
      if (x === y) continue;
      const key = x < y ? `${x} ${y}` : `${y} ${x}`;
      faces.set(key, [...(faces.get(key) ?? []), normal]);
    }
  }
  return new Set([...faces].filter(([, n]) => n.length === 1 || (turned && n.length === 2 && n[0].dot(n[1]) < -0.7)).map(([key]) => key));
}

describe.each(LODS)('%s hems and cards', (name) => {
  const k = LODS.indexOf(name);
  const SHIRT = HUMAN_ROLES.indexOf('shirt'), FEATURES = HUMAN_ROLES.indexOf('features');

  test('aHem is one float a vertex, in metres, never below 0', () => {
    const a = template.lods[k].geometry.getAttribute('aHem');
    expect(a).toBeDefined();
    expect(a.itemSize).toBe(1);
    expect(a.array).toBeInstanceOf(Float32Array);
    expect(a.count).toBe(template.lods[k].geometry.getAttribute('position').count);
    for (let v = 0; v < a.count; v++) {
      expect(Number.isFinite(a.getX(v))).toBe(true);
      expect(a.getX(v)).toBeGreaterThanOrEqual(0);
      expect(a.getX(v)).toBeLessThanOrEqual(1); // a part with no open edge holds 1: a metre, far from any hem
    }
  });

  test('aHem is 0 on the shirt\'s hem, its cuffs and every open edge it has, and grows away from them', () => {
    const g = template.lods[k].geometry, p = g.getAttribute('position'), part = g.getAttribute('part'), hem = g.getAttribute('aHem');
    const id = welded(g), open = openEdges(g, (v) => id[v]);
    const onOpen = new Set([...open].flatMap((key) => key.split(' ').map(Number)));
    const shirt = [...Array(p.count).keys()].filter((v) => part.getX(v) === SHIRT);
    let edge = 0;
    for (const v of shirt) if (onOpen.has(id[v])) { expect(hem.getX(v), `shirt vertex ${v} on an open edge`).toBe(0); edge++; }
    expect(edge).toBeGreaterThan(20);
    // The hem: the shirt's lowest vertex, on an open edge. The cuffs: its farthest out along each arm (Bram stands in a
    // T-pose), where the sleeve turns back inside: a fold, not an open edge, and a hem all the same.
    const by = (f: (v: number) => number) => shirt.reduce((best, v) => (f(v) < f(best) ? v : best));
    const low = by((w) => p.getY(w));
    expect(onOpen.has(id[low]), `shirt vertex ${low}, its lowest, is on the hem`).toBe(true);
    expect(hem.getX(low)).toBe(0);
    for (const cuff of [by((w) => p.getX(w)), by((w) => -p.getX(w))]) {
      expect(Math.abs(p.getX(cuff)), 'the sleeve runs to the wrist').toBeGreaterThan(0.65);
      expect(onOpen.has(id[cuff]), `shirt vertex ${cuff}: the cuff is turned back, not open`).toBe(false);
      expect(hem.getX(cuff), `shirt vertex ${cuff} at the cuff`).toBe(0);
      // and the sleeve a hand's width up the arm from the cuff is no hem
      const up = by((w) => Math.abs(Math.abs(p.getX(w)) - (Math.abs(p.getX(cuff)) - 0.09)) + Math.abs(p.getY(w) - p.getY(cuff)) * 0.2 + (Math.sign(p.getX(w)) === Math.sign(p.getX(cuff)) ? 0 : 9));
      expect(hem.getX(up), `shirt vertex ${up} up the sleeve`).toBeGreaterThan(0.03);
    }
    // Off the edges it is the distance to the nearest: a vertex in the middle of the chest is more than 5 cm from any.
    const chest = by((w) => Math.abs(p.getX(w)) + Math.abs(p.getY(w) - 1.3) - (p.getZ(w) > 0 ? 0 : 1));
    expect(hem.getX(chest)).toBeGreaterThan(0.05);
  });

  test('aHem is not 0 along a UV seam inside a part (the positions are welded to find the hems)', () => {
    const g = template.lods[k].geometry, p = g.getAttribute('position'), uv = g.getAttribute('uv'), part = g.getAttribute('part'), hem = g.getAttribute('aHem');
    const id = welded(g), weldedOpen = openEdges(g, (v) => id[v], true), rawOpen = openEdges(g, (v) => v);
    const onWeldedOpen = new Set([...weldedOpen].flatMap((key) => key.split(' ').map(Number)));
    const onRawOpen = new Set([...rawOpen].flatMap((key) => key.split(' ').map(Number)));
    const at = new Map<number, number[]>();
    for (let v = 0; v < p.count; v++) at.set(id[v], [...(at.get(id[v]) ?? []), v]);
    const hasTwin = (v: number): boolean => at.get(id[v])!.some((w) => uv.getX(w) !== uv.getX(v) || uv.getY(w) !== uv.getY(v));
    // A UV seam: a vertex with a twin at its place, in its part, with another UV; inside the part: on no hem edge.
    let seam = 0, rawWouldHem = 0;
    for (let v = 0; v < p.count; v++) {
      if (part.getX(v) !== SHIRT || !hasTwin(v) || onWeldedOpen.has(id[v])) continue;
      seam++;
      expect(hem.getX(v), `seam vertex ${v} at ${p.getX(v).toFixed(3)} ${p.getY(v).toFixed(3)}`).toBeGreaterThan(1e-4);
      if (onRawOpen.has(v)) rawWouldHem++;
    }
    expect(seam, 'the shirt has UV seams inside it').toBeGreaterThan(10);
    expect(rawWouldHem, 'the unwelded index would call them hems').toBeGreaterThan(10);
  });

  test('aCard names each features card: on each side the brow above, then the upper lash line, then the lower', () => {
    const g = template.lods[k].geometry, p = g.getAttribute('position'), part = g.getAttribute('part'), card = g.getAttribute('aCard');
    expect([...HUMAN_CARDS]).toEqual(['none', 'brow', 'lashUpper', 'lashLower']);
    expect(card).toBeDefined();
    expect(card.itemSize).toBe(1);
    expect(card.array).toBeInstanceOf(Uint8Array);
    const ys = new Map<string, number[]>();
    for (let v = 0; v < p.count; v++) {
      if (part.getX(v) !== FEATURES) { expect(card.getX(v), `vertex ${v} off the features`).toBe(0); continue; }
      expect(card.getX(v), `features vertex ${v}`).toBeGreaterThan(0);
      const key = `${Math.sign(p.getX(v))} ${card.getX(v)}`;
      ys.set(key, [...(ys.get(key) ?? []), p.getY(v)]);
    }
    const mean = (a: number[]): number => a.reduce((s, y) => s + y, 0) / a.length;
    // LOD0 has the brows and both lash lines; LOD1 the brows alone.
    const kinds = k === 0 ? [1, 2, 3] : [1];
    for (const side of [-1, 1]) {
      expect([...ys.keys()].filter((key) => key.startsWith(`${side} `)).map((key) => Number(key.split(' ')[1])).sort()).toEqual(kinds);
      for (let i = 1; i < kinds.length; i++) {
        expect(mean(ys.get(`${side} ${kinds[i - 1]}`)!), `side ${side}: ${HUMAN_CARDS[kinds[i - 1]]} above ${HUMAN_CARDS[kinds[i]]}`)
          .toBeGreaterThan(mean(ys.get(`${side} ${kinds[i]}`)!));
      }
    }
    // The brows are the MakeHuman eyebrow001 cards: their UVs lie in its two brows' rows of the atlas.
    const uv = g.getAttribute('uv');
    for (let v = 0; v < p.count; v++) {
      if (card.getX(v) !== 1) continue;
      const row = p.getX(v) > 0 ? [0.3, 0.5] : [0.57, 0.78];
      expect(uv.getY(v)).toBeGreaterThan(row[0]);
      expect(uv.getY(v)).toBeLessThan(row[1]);
    }
  });
});

// aLash: on a lash card, how far a vertex is from the card's root row (where it meets the lid) toward its tip row, 0 to
// 1 (a normalised byte); 0 off the lash cards. The cards are strips of rows, root to tip, so the look cuts the lash
// line out along the root whatever way the card's UVs run (they curve, and turn at the outer corner).
describe('lod0 lash rows', () => {
  test('aLash runs 0 at each lash card\'s root row to 1 at its tip row, and grows away from the eye', () => {
    const g = template.lods[0].geometry, p = g.getAttribute('position'), part = g.getAttribute('part'), card = g.getAttribute('aCard');
    const lash = g.getAttribute('aLash'), centre = g.getAttribute('eyeCentre');
    expect(lash).toBeDefined();
    expect(lash.itemSize).toBe(1);
    expect(lash.array).toBeInstanceOf(Uint8Array);
    expect(lash.normalized).toBe(true);
    const eye = new Map<number, THREE.Vector3>(); // side → its eyeball's centre
    for (let v = 0; v < p.count; v++) if (part.getX(v) === HUMAN_ROLES.indexOf('eyes')) eye.set(Math.sign(p.getX(v)), vec(centre, v));
    for (let v = 0; v < p.count; v++) if (card.getX(v) < 2) expect(lash.getX(v), `vertex ${v} off the lashes`).toBe(0);
    for (const kind of [2, 3]) {
      for (const side of [-1, 1]) {
        const vs = [...Array(p.count).keys()].filter((v) => card.getX(v) === kind && Math.sign(p.getX(v)) === side);
        const t = vs.map((v) => lash.getX(v)), d = vs.map((v) => vec(p, v).distanceTo(eye.get(side)!));
        expect(Math.min(...t), `${HUMAN_CARDS[kind]} ${side}`).toBe(0);
        expect(Math.max(...t)).toBeCloseTo(1, 5);
        // Five rows: 0, 1/4, ..., 1.
        expect(new Set(t.map((x) => Math.round(x * 4))).size).toBe(5);
        for (const x of t) expect(Math.abs(x * 4 - Math.round(x * 4))).toBeLessThan(0.01);
        // The root row is the nearer the eye everywhere along the card: the mean distance grows row by row.
        const mean = (r: number): number => {
          const ds = d.filter((_, i) => Math.round(t[i] * 4) === r);
          return ds.reduce((s, x) => s + x, 0) / ds.length;
        };
        for (let r = 1; r <= 4; r++) expect(mean(r), `${HUMAN_CARDS[kind]} ${side} row ${r}`).toBeGreaterThan(mean(r - 1));
      }
    }
  });
});
