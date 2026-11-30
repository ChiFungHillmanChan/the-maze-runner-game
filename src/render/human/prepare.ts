import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { makePose, normaliseRig, type HumanContact, type HumanFoot, type HumanRig } from './rig';

// A new person made ready to clone (public/humans, tools/people/make_people.py): each of the two LODs is one skinned
// mesh, its primitives merged. A material's name is its role (HUMAN_ROLES), written per vertex as `part`; the blink and
// jaw morph targets, which a shader moves in bind space, become per-vertex deltas; and each eyeball vertex holds its
// eyeball's centre, which blink and gaze turn about. The GLB is indexed with exported normals and UVs, so none is welded
// or recomputed (ruling R5): a UV seam stays a seam. The morph targets themselves are dropped from the geometry. The
// material here is a placeholder: the people's material (lookB's dressHuman) replaces it. For the look, each vertex also
// holds how far it is from its part's nearest open edge (aHem, ruling R23) and, on the features part, which card it is on
// (aCard) and, on a lash card, which of its rows (aLash): MakeHuman's brows and lash lines are alpha cards, which the
// look cuts out, and the brows' UVs and the lashes' overlap (they map two textures), so a UV alone cannot tell them apart.

/** The roles a part of a human takes, in the order `part` holds them: a material's name is its role. `spare` is unused. */
export const HUMAN_ROLES = ['skin', 'hair', 'shirt', 'trousers', 'accent', 'features', 'eyes', 'spare'] as const;
export type HumanRole = (typeof HUMAN_ROLES)[number];

/** What aCard holds, by index: off the features part, a brow, an upper lash line, a lower lash line. */
export const HUMAN_CARDS = ['none', 'brow', 'lashUpper', 'lashLower'] as const;

/** A human, prepared: its scene, its normalised rig, and its near and far LODs (one mesh each, named lod0 and lod1). */
export interface HumanTemplate {
  readonly root: THREE.Object3D;
  readonly rig: HumanRig;
  readonly lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh];
}

const LOD_NAMES = ['lod0', 'lod1'] as const;
const EYES = HUMAN_ROLES.indexOf('eyes');
const FEATURES = HUMAN_ROLES.indexOf('features');
/** aHem on a part with no hem edge: a metre, far from any hem (the mockup's addHem). */
const NO_HEM = 1;
/** Two faces whose normals' dot is below this (more than 134 degrees apart) turn the cloth back: its edge is a hem. */
const TURNED_BACK = -0.7;

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function skinnedUnder(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/**
 * A primitive's morph target `name` as one delta per vertex, relative to its position (glTF's own, and three's when
 * morphTargetsRelative): zeros for a primitive without it.
 */
function morphDelta(m: THREE.SkinnedMesh, name: string): THREE.BufferAttribute {
  const g = m.geometry, position = g.getAttribute('position');
  const out = new Float32Array(3 * position.count);
  const at = m.morphTargetDictionary?.[name];
  const target = at === undefined ? undefined : g.morphAttributes.position?.[at];
  if (target) {
    for (let v = 0; v < position.count; v++) {
      out[3 * v] = target.getX(v) - (g.morphTargetsRelative ? 0 : position.getX(v));
      out[3 * v + 1] = target.getY(v) - (g.morphTargetsRelative ? 0 : position.getY(v));
      out[3 * v + 2] = target.getZ(v) - (g.morphTargetsRelative ? 0 : position.getZ(v));
    }
  }
  return new THREE.BufferAttribute(out, 3);
}

/** The centroid of each eyeball (left, then right: by the sign of x, at bind) of the `eyes` vertices of these geometries. */
function eyeballCentres(geometries: readonly THREE.BufferGeometry[]): [THREE.Vector3, THREE.Vector3] {
  const sum = [new THREE.Vector3(), new THREE.Vector3()], count = [0, 0];
  for (const g of geometries) {
    const position = g.getAttribute('position'), part = g.getAttribute('part');
    for (let v = 0; v < position.count; v++) {
      if (part.getX(v) !== EYES) continue;
      const side = position.getX(v) < 0 ? 0 : 1;
      sum[side].x += position.getX(v);
      sum[side].y += position.getY(v);
      sum[side].z += position.getZ(v);
      count[side]++;
    }
  }
  if (count[0] === 0 || count[1] === 0) throw new Error('prepareHuman: a LOD needs an eyeball on each side');
  return [sum[0].divideScalar(count[0]), sum[1].divideScalar(count[1])];
}

/**
 * Each vertex's id among the vertices of its own part at its exact place: the lowest such vertex. The topology a UV seam
 * (or a hard normal) does not split, for finding edges only: the mesh itself stays unwelded (ruling R5).
 */
function weldIds(g: THREE.BufferGeometry): Int32Array {
  const p = g.getAttribute('position'), part = g.getAttribute('part'), first = new Map<string, number>(), out = new Int32Array(p.count);
  for (let v = 0; v < p.count; v++) {
    const key = `${part.getX(v)} ${p.getX(v)} ${p.getY(v)} ${p.getZ(v)}`;
    let at = first.get(key);
    if (at === undefined) first.set(key, (at = v));
    out[v] = at;
  }
  return out;
}

/**
 * aHem (ruling R23, the mockup's addHem): each vertex's distance, in the geometry's units (metres), to the nearest hem
 * edge of its own part, or NO_HEM on a part with none. A hem edge is an open edge, one triangle alone uses once the
 * part's positions are welded (so a UV seam is not one), or a turned-back edge, where two triangles' faces point more
 * than TURNED_BACK apart: MakeHuman's clothes turn a cuff, a collar or a shoe's welt back inside, so the cloth's edge you
 * see is a fold and its open edge lies inside (Bram's sleeves run out to the wrist, 72 cm from the middle, and turn
 * back to an open edge at 54 cm). The mockup's pack had open cuffs.
 */
function hemDistances(g: THREE.BufferGeometry, id: Int32Array): Float32Array {
  const p = g.getAttribute('position'), part = g.getAttribute('part'), index = g.index!, n = p.count;
  // Each welded edge a·n + b (a < b): how many triangles use it, and whether two that do turn back on each other.
  const uses = new Map<number, { count: number; face: number; turned: boolean }>();
  const normals = new Float32Array(index.count); // each triangle's face normal, at its first index's slot
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    pa.fromBufferAttribute(p, index.getX(i));
    pb.fromBufferAttribute(p, index.getX(i + 1)).sub(pa);
    pc.fromBufferAttribute(p, index.getX(i + 2)).sub(pa);
    pb.cross(pc).normalize().toArray(normals, i);
    for (let e = 0; e < 3; e++) {
      const a = id[index.getX(i + e)], b = id[index.getX(i + ((e + 1) % 3))];
      if (a === b) continue;
      const key = a < b ? a * n + b : b * n + a, use = uses.get(key);
      if (!use) { uses.set(key, { count: 1, face: i, turned: false }); continue; }
      use.count++;
      const f = use.face;
      use.turned = normals[f] * normals[i] + normals[f + 1] * normals[i + 1] + normals[f + 2] * normals[i + 2] < TURNED_BACK;
    }
  }
  // Each part's hem edges, as segments: ax ay az bx by bz.
  const segments = HUMAN_ROLES.map((): number[] => []);
  for (const [key, use] of uses) {
    if (use.count !== 1 && !(use.count === 2 && use.turned)) continue;
    const a = Math.floor(key / n), b = key - a * n;
    segments[part.getX(a)].push(p.getX(a), p.getY(a), p.getZ(a), p.getX(b), p.getY(b), p.getZ(b));
  }
  const out = new Float32Array(n).fill(NO_HEM);
  for (let v = 0; v < n; v++) {
    const seg = segments[part.getX(v)];
    if (seg.length === 0) continue;
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
    let best = Infinity;
    for (let s = 0; s < seg.length && best > 0; s += 6) {
      const ax = seg[s], ay = seg[s + 1], az = seg[s + 2], dx = seg[s + 3] - ax, dy = seg[s + 4] - ay, dz = seg[s + 5] - az;
      const l = dx * dx + dy * dy + dz * dz;
      const t = l > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / l)) : 0;
      const ex = ax + dx * t - x, ey = ay + dy * t - y, ez = az + dz * t - z;
      best = Math.min(best, ex * ex + ey * ey + ez * ez);
    }
    out[v] = Math.sqrt(best);
  }
  return out;
}

/**
 * aCard: the features part's cards (its pieces, joined through welded places), on each side (the sign of a card's
 * centroid's x) the highest a brow, the next the upper lash line, the next the lower; 0 off the features part. A LOD may
 * have the brows alone (LOD1) or the brows and the upper lashes; more than three cards a side is no MakeHuman face's.
 */
function cardKinds(g: THREE.BufferGeometry, id: Int32Array): Uint8Array {
  const p = g.getAttribute('position'), part = g.getAttribute('part'), index = g.index!;
  const parent = new Int32Array(p.count).map((_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = id[index.getX(i)];
    if (part.getX(a) !== FEATURES) continue;
    for (let e = 1; e < 3; e++) parent[find(id[index.getX(i + e)])] = find(a);
  }
  const cards = new Map<number, { x: number; y: number; n: number }>();
  for (let v = 0; v < p.count; v++) {
    if (part.getX(v) !== FEATURES) continue;
    const root = find(id[v]), c = cards.get(root) ?? { x: 0, y: 0, n: 0 };
    c.x += p.getX(v); c.y += p.getY(v); c.n++;
    cards.set(root, c);
  }
  const kind = new Map<number, number>();
  for (const side of [-1, 1]) {
    const mine = [...cards].filter(([, c]) => Math.sign(c.x) === side).sort((a, b) => b[1].y / b[1].n - a[1].y / a[1].n);
    if (mine.length > HUMAN_CARDS.length - 1) throw new Error(`prepareHuman: ${mine.length} features cards on one side, not a brow and two lash lines`);
    mine.forEach(([root], i) => kind.set(root, i + 1));
  }
  const out = new Uint8Array(p.count);
  for (let v = 0; v < p.count; v++) if (part.getX(v) === FEATURES) out[v] = kind.get(find(id[v])) ?? 0;
  return out;
}

/**
 * aLash: on each lash card (aCard 2 or 3), its rows from the root (0, where it meets the lid) to the tip (1), as a
 * normalised byte; 0 elsewhere. A card is a strip of rows. The root row is found as the strip's boundary vertices
 * nearer the eyeball than their neighbours are; each vertex's row is its edge hops from it (a quad's diagonal joins
 * the next row, so a hop is a row), over the tip row's. Throws on a lash card with no eyeball on its side.
 */
function lashRows(g: THREE.BufferGeometry, id: Int32Array, cards: Uint8Array): Uint8Array {
  const p = g.getAttribute('position'), part = g.getAttribute('part'), centre = g.getAttribute('eyeCentre'), index = g.index!;
  const eye = new Map<number, THREE.Vector3>();
  for (let v = 0; v < p.count; v++) if (part.getX(v) === EYES) eye.set(Math.sign(p.getX(v)), new THREE.Vector3().fromBufferAttribute(centre, v));
  const out = new Uint8Array(p.count);
  const lash = (v: number): boolean => cards[v] >= 2;
  // The lash cards' welded edges: neighbours, and the open ones (one triangle uses them).
  const near = new Map<number, Set<number>>(), uses = new Map<string, number>();
  for (let i = 0; i < index.count; i += 3) {
    if (!lash(index.getX(i))) continue;
    for (let e = 0; e < 3; e++) {
      const a = id[index.getX(i + e)], b = id[index.getX(i + ((e + 1) % 3))];
      if (a === b) continue;
      for (const [x, y] of [[a, b], [b, a]]) near.set(x, (near.get(x) ?? new Set()).add(y));
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const edge = new Set<number>();
  for (const [key, n] of uses) if (n === 1) for (const v of key.split(' ')) edge.add(Number(v));
  const away = new Map<number, number>(); // welded vertex → its distance from its side's eyeball centre
  for (const v of near.keys()) {
    const centreOf = eye.get(Math.sign(p.getX(v)));
    if (!centreOf) throw new Error('prepareHuman: a lash card with no eyeball on its side');
    away.set(v, new THREE.Vector3().fromBufferAttribute(p, v).distanceTo(centreOf));
  }
  // Root: on the boundary, and nearer the eye than its neighbours on average. Then hops, breadth first, per card.
  const hops = new Map<number, number>();
  let front: number[] = [];
  for (const [v, ns] of near) {
    if (!edge.has(v)) continue;
    let sum = 0;
    for (const w of ns) sum += away.get(w)!;
    if (away.get(v)! < sum / ns.size) { hops.set(v, 0); front.push(v); }
  }
  while (front.length > 0) {
    const next: number[] = [];
    for (const v of front) for (const w of near.get(v)!) if (!hops.has(w)) { hops.set(w, hops.get(v)! + 1); next.push(w); }
    front = next;
  }
  // Each card's tip row: the most hops three or more of its vertices have (a corner the root test missed can lie a hop
  // further, and is held at the tip). Cards are told apart by kind and side (one card each).
  const count = new Map<string, number>(), cardKey = (v: number): string => `${cards[v]} ${Math.sign(p.getX(v))}`;
  for (const [v, h] of hops) count.set(`${cardKey(v)} ${h}`, (count.get(`${cardKey(v)} ${h}`) ?? 0) + 1);
  const tip = new Map<string, number>();
  for (const [key, n] of count) {
    const at = key.lastIndexOf(' '), card = key.slice(0, at), h = Number(key.slice(at + 1));
    if (n >= 3) tip.set(card, Math.max(tip.get(card) ?? 0, h));
  }
  for (let v = 0; v < p.count; v++) {
    if (!lash(v)) continue;
    const m = tip.get(cardKey(id[v])) ?? 0;
    out[v] = m > 0 ? Math.round(255 * Math.min(1, (hops.get(id[v]) ?? 0) / m)) : 0;
  }
  return out;
}

/**
 * One LOD's primitives as one SkinnedMesh on their skeleton, in the primitives' order, in place of the LOD's node. Its
 * jaw delta is zero unless `talks`: a far person does not talk.
 */
function mergeLod(scene: THREE.Object3D, name: (typeof LOD_NAMES)[number], talks: boolean): THREE.SkinnedMesh {
  const node = scene.getObjectByName(name);
  if (!node) throw new Error(`prepareHuman: no ${name} node`);
  const prims = skinnedUnder(node);
  if (prims.length === 0) throw new Error(`prepareHuman: ${name} has no skinned mesh`);
  const first = prims[0];
  const geometries = prims.map((m): THREE.BufferGeometry => {
    if (m.skeleton !== first.skeleton || m.parent !== first.parent) throw new Error(`prepareHuman: the parts of ${name} are not on one skeleton`);
    const role = HUMAN_ROLES.indexOf((m.material as THREE.Material).name as HumanRole);
    if (role < 0) throw new Error(`prepareHuman: ${name} has a part, ${(m.material as THREE.Material).name}, that is no role`);
    const source = m.geometry, n = source.getAttribute('position').count;
    const g = new THREE.BufferGeometry();
    for (const a of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
      const attribute = source.getAttribute(a);
      if (!attribute) throw new Error(`prepareHuman: a part of ${name} has no ${a}`);
      g.setAttribute(a, attribute);
    }
    g.setIndex(source.index ?? [...Array(n).keys()]);
    g.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(n).fill(role), 1));
    g.setAttribute('blinkDelta', morphDelta(m, 'blink'));
    g.setAttribute('jawDelta', talks ? morphDelta(m, 'jaw') : new THREE.BufferAttribute(new Float32Array(3 * n), 3));
    g.setAttribute('eyeCentre', new THREE.BufferAttribute(new Float32Array(3 * n), 3)); // the eyes' own, below
    return g;
  });

  // Each eye vertex's own eyeball's centre.
  const [left, right] = eyeballCentres(geometries);
  for (const g of geometries) {
    const position = g.getAttribute('position'), part = g.getAttribute('part'), centre = g.getAttribute('eyeCentre') as THREE.BufferAttribute;
    for (let v = 0; v < position.count; v++) {
      if (part.getX(v) === EYES) centre.setXYZ(v, ...(position.getX(v) < 0 ? left : right).toArray() as [number, number, number]);
    }
  }

  const merged = mergeGeometries(geometries, false);
  if (!merged) throw new Error(`prepareHuman: the parts of ${name} would not merge`);
  for (const g of geometries) g.dispose();
  for (const m of prims) m.geometry.dispose();
  const id = weldIds(merged);
  merged.setAttribute('aHem', new THREE.BufferAttribute(hemDistances(merged, id), 1));
  const cards = cardKinds(merged, id);
  merged.setAttribute('aCard', new THREE.BufferAttribute(cards, 1));
  merged.setAttribute('aLash', new THREE.BufferAttribute(lashRows(merged, id, cards), 1, true));

  const mesh = new THREE.SkinnedMesh(merged, new THREE.MeshStandardMaterial({ name: 'human' }));
  mesh.name = name;
  const parent = node.parent!;
  node.updateMatrix();
  first.updateMatrix();
  new THREE.Matrix4().multiplyMatrices(node.matrix, first.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
  node.removeFromParent();
  parent.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  return mesh;
}

/**
 * Makes a loaded human (GLTFLoader's scene, rebuilt in place) a template: each LOD one SkinnedMesh with the attributes
 * position, normal, uv, skinIndex, skinWeight, `part` (the index of the vertex's material's name in HUMAN_ROLES, Uint8),
 * `blinkDelta` and `jawDelta` (the morph targets of those names, relative, in the geometry's own space, three floats a
 * vertex) and `eyeCentre` (an eye vertex's own eyeball's centroid, left or right by the sign of x; zero on every other
 * vertex), `aHem` (metres to the nearest hem of the vertex's part, an open or a turned-back edge of its welded
 * positions: a float a vertex, 1 on a part with none), `aCard` (HUMAN_CARDS: which features card a vertex is on, 0
 * off the features part; Uint8) and `aLash` (on a lash card, its row from the root, 0, to the tip, 1; a normalised
 * Uint8, 0 elsewhere).
 * LOD1's jawDelta is all zero. The morph targets are not kept. The rig is normalised on the merged meshes.
 */
export function prepareHuman(gltfScene: THREE.Object3D): HumanTemplate {
  gltfScene.updateMatrixWorld(true);
  const lods: [THREE.SkinnedMesh, THREE.SkinnedMesh] = [mergeLod(gltfScene, 'lod0', true), mergeLod(gltfScene, 'lod1', false)];
  gltfScene.updateMatrixWorld(true);
  return { root: gltfScene, rig: normaliseRig(gltfScene, lods), lods };
}

/**
 * One person: a SkeletonUtils clone of the template with its own bones and a rig of its own (the template's hip height
 * and contact points, which need no new measuring, on the clone's bones, and a pose guard of its own: makePose). Every
 * geometry is the template's, shared; the
 * materials are shared too, until the people's material (Task 6) gives each person its own.
 */
export function makeHuman(t: HumanTemplate): { person: THREE.Object3D; rig: HumanRig; lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh] } {
  const person = cloneSkinned(t.root);
  const own = (b: THREE.Bone): THREE.Bone => {
    const found = person.getObjectByName(b.name);
    if (!found || !(found as THREE.Bone).isBone) throw new Error(`makeHuman: no bone ${b.name}`);
    return found as THREE.Bone;
  };
  const bones = new Map([...t.rig.bones].map(([joint, b]) => [joint, own(b)]));
  const feet = t.rig.feet.map((f): HumanFoot => ({ upper: own(f.upper), lower: own(f.lower), foot: own(f.foot), contacts: f.contacts, heel: f.heel }));
  const body = t.rig.body.map((c): HumanContact => ({ bone: own(c.bone), points: c.points, radius: c.radius }));
  const lods = LOD_NAMES.map((name) => person.getObjectByName(name) as THREE.SkinnedMesh) as [THREE.SkinnedMesh, THREE.SkinnedMesh];
  return { person, rig: { root: person, bones, hipHeight: t.rig.hipHeight, feet, body, pose: makePose(bones) }, lods };
}

/** Shows one LOD of a person and hides the other. */
export function setHumanLod(lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh], lod: 0 | 1): void {
  lods[0].visible = lod === 0;
  lods[1].visible = lod === 1;
}
