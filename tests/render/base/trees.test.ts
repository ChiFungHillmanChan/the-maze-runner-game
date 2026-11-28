import * as THREE from 'three';
import { expect, test } from 'vitest';
import { TREES } from '../../../src/core/baseLayout';
import { FELL_ORDER } from '../../../src/people/duties';
import { LEAF_SHARE, STUMP, SWAY, TREE_SHAPES, TRUNK_R, buildForest, buildTree, treeKind, type Forest } from '../../../src/render/base/trees';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { WIND } from '../../../src/render/gfx/wind';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The forest (Task 8), built in Node on stand-ins (no bank), as the game will wear it.

const forest = buildForest(new Surfaces('high', null));

const instanced = (root: THREE.Object3D): THREE.InstancedMesh[] => {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) out.push(o as THREE.InstancedMesh); });
  return out;
};
const barkMeshes = (root: THREE.Object3D) => instanced(root).filter((m) => /^trees:[^:]+:bark$/.test(m.name));
const leafMeshes = (root: THREE.Object3D) => instanced(root).filter((m) => /^trees:[^:]+:leaves$/.test(m.name));
const stumpMesh = (f: Forest) => f.getObjectByName('trees:stumps') as THREE.InstancedMesh;
const material = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
/** An instance's matrix is held in 32-bit floats: a tree's place as its instance holds it. */
const f32 = Math.fround;

/** { x, z, scale } of every instance with a non-zero matrix, bark meshes only. */
function placedTrees(f: Forest): { x: number; z: number; scale: number }[] {
  const out: { x: number; z: number; scale: number }[] = [];
  for (const m of barkMeshes(f)) {
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, _m);
      if (Math.abs(_m.determinant()) < 1e-12) continue;
      _m.decompose(_p, _q, _s);
      out.push({ x: _p.x, z: _p.z, scale: _s.x });
    }
  }
  return out;
}

/** { x, z, height } of every stump drawn, in instance order. */
function stumps(f: Forest): { x: number; z: number; height: number }[] {
  const m = stumpMesh(f);
  m.geometry.computeBoundingBox();
  const tall = m.geometry.boundingBox!.max.y - m.geometry.boundingBox!.min.y;
  return Array.from({ length: m.count }, (_, i) => {
    m.getMatrixAt(i, _m);
    _m.decompose(_p, _q, _s);
    return { x: _p.x, z: _p.z, height: _s.y * tall };
  });
}

const matrixVersions = (f: Forest) => instanced(f).map((m) => m.instanceMatrix.version);

/** What the material's onBeforeCompile makes of three's standard shaders. */
function patched(mat: THREE.Material): { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string } {
  const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return sh;
}

/** The cards' scale (uCard), which every foliage material of the forest shares. */
function cardScale(f: THREE.Object3D): number {
  const values = leafMeshes(f).map((m) => patched(material(m)).uniforms.uCard.value as number);
  expect(new Set(values).size).toBe(1);
  return values[0];
}

/** Card k's four corners in a leaves geometry: [vertex index of each]. Cards are written four vertices and six indices each. */
const cards = (geo: THREE.BufferGeometry) => geo.getAttribute('position').count / 4;

test('a tree stands on every trunk circle, its trunk the circle\'s size', () => {
  const seen = placedTrees(forest);
  expect(seen).toHaveLength(TREES.length);
  TREES.forEach((t) => {
    const m = seen.find((s) => Math.hypot(s.x - f32(t.x), s.z - f32(t.z)) < 1e-6)!;
    expect(m.scale * TRUNK_R).toBeCloseTo(t.r);
  });
  // Every shape's trunk is TRUNK_R round at the ground, so a tree's foot is its collision circle.
  for (const shape of TREE_SHAPES) {
    const bark = buildTree(shape, new Surfaces('high', null)).getObjectByName(`trees:${shape}:bark`) as THREE.InstancedMesh;
    const pos = bark.geometry.getAttribute('position');
    let foot = 0;
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i)) < 0.35) foot = Math.max(foot, Math.hypot(pos.getX(i), pos.getZ(i)));
    expect(foot, shape).toBeGreaterThan(TRUNK_R * 0.95);
    expect(foot, shape).toBeLessThan(TRUNK_R * 1.05);
  }
});

test('both kinds grow, and no tree outgrows the walls', () => {
  const pines = TREES.filter((_, i) => treeKind(i) === 'pine').length;
  expect(pines / TREES.length).toBeGreaterThan(0.3);
  expect(pines / TREES.length).toBeLessThan(0.7);
  expect(new THREE.Box3().setFromObject(forest).max.y).toBeLessThan(20);
  // Each tree is an instance of its own kind's shape.
  const kindOf = new Map<string, string>();
  for (const m of barkMeshes(forest)) for (let i = 0; i < m.count; i++) {
    m.getMatrixAt(i, _m);
    _m.decompose(_p, _q, _s);
    kindOf.set(`${_p.x.toFixed(5)},${_p.z.toFixed(5)}`, m.name.split(':')[1]);
  }
  TREES.forEach((t, i) => expect(kindOf.get(`${f32(t.x).toFixed(5)},${f32(t.z).toFixed(5)}`)!.startsWith(treeKind(i))).toBe(true));
  expect(barkMeshes(forest).map((m) => m.name.split(':')[1]).sort()).toEqual([...TREE_SHAPES].sort());
});

test('six draws, three of them casting, and a seventh once a tree is felled; under 200,000 triangles', () => {
  const c = drawCost(forest);
  expect(c.draws).toBe(6);
  expect(c.casting).toBe(3);
  expect(c.triangles).toBeLessThan(200_000);
  forest.fell(1);
  expect(drawCost(forest).draws).toBe(7);
  expect(drawCost(forest).casting).toBe(3); // a stump casts none
  forest.fell(0);
});

test('felling makes stumps in FELL_ORDER and takes the trees away; unfelling brings them back', () => {
  forest.fell(3);
  expect(stumps(forest).map((s) => [s.x, s.z])).toEqual(FELL_ORDER.slice(0, 3).map((i) => [f32(TREES[i].x), f32(TREES[i].z)]));
  expect(placedTrees(forest)).toHaveLength(TREES.length - 3);
  for (const i of FELL_ORDER.slice(0, 3)) expect(placedTrees(forest).some((s) => Math.hypot(s.x - f32(TREES[i].x), s.z - f32(TREES[i].z)) < 1e-6)).toBe(false);
  expect(stumps(forest)[0].height).toBeCloseTo(STUMP);
  // The stump's foot is the tree's collision circle.
  const m = stumpMesh(forest), pos = m.geometry.getAttribute('position');
  let r = 0;
  for (let i = 0; i < pos.count; i++) r = Math.max(r, Math.hypot(pos.getX(i), pos.getZ(i)));
  m.getMatrixAt(0, _m);
  _m.decompose(_p, _q, _s);
  expect(r * _s.x).toBeCloseTo(TREES[FELL_ORDER[0]].r);
  // Every leaf of a felled tree is gone too.
  for (const leaves of leafMeshes(forest)) {
    const bark = forest.getObjectByName(leaves.name.replace(':leaves', ':bark')) as THREE.InstancedMesh;
    for (let i = 0; i < leaves.count; i++) {
      leaves.getMatrixAt(i, _m);
      const gone = Math.abs(_m.determinant()) < 1e-12;
      bark.getMatrixAt(i, _m);
      expect(gone).toBe(Math.abs(_m.determinant()) < 1e-12);
    }
  }
  forest.fell(0);
  expect(placedTrees(forest)).toHaveLength(TREES.length);
  expect(stumps(forest)).toHaveLength(0);
});

test('a felled count at the edges (Review Focus 4)', () => {
  for (const [given, want] of [[999, FELL_ORDER.length], [-4, 0], [NaN, 0], [2.9, 2], [Infinity, FELL_ORDER.length], [-Infinity, 0]] as const) {
    forest.fell(given);
    expect(forest.felled).toBe(want);
    expect(stumpMesh(forest).count).toBe(want);
    expect(placedTrees(forest)).toHaveLength(TREES.length - want);
  }
  forest.fell(5);
  const before = matrixVersions(forest);
  forest.fell(5); // the same count again uploads nothing
  expect(matrixVersions(forest)).toEqual(before);
  forest.fell(0);
});

test('Detail distance thins the leaves by draw range and a uniform, nothing else (Review Focus 3)', () => {
  const leaves = leafMeshes(forest), geo = leaves.map((m) => m.geometry), mat = leaves.map((m) => m.material), all = leaves.map((m) => m.geometry.index!.count);
  // Until told, it draws as `far`: every card, at its size.
  leaves.forEach((m, k) => expect(m.geometry.drawRange.count).toBe(all[k]));
  expect(cardScale(forest)).toBe(1);
  for (const [detail, v] of [['near', HIGH], ['medium', HIGH], ['near', LOW]] as const) {
    tell(forest, { ...v, detail });
    const [share, scale] = LEAF_SHARE[detail];
    leaves.forEach((m, k) => {
      expect(m.geometry).toBe(geo[k]);
      expect(m.material).toBe(mat[k]);
      expect(m.visible).toBe(true);
      expect(m.geometry.drawRange.start).toBe(0);
      expect(m.geometry.drawRange.count % 6).toBe(0); // a whole card: six indices
      expect(m.geometry.drawRange.count / all[k]).toBeCloseTo(share, 1);
    });
    expect(cardScale(forest)).toBe(scale);
  }
  expect(LEAF_SHARE.near).toEqual([0.45, 1.35]);
  expect(LEAF_SHARE.medium).toEqual([0.7, 1.15]);
  tell(forest, { ...HIGH, detail: 'far' });
  leaves.forEach((m, k) => expect(m.geometry.drawRange.count).toBe(all[k]));
  expect(cardScale(forest)).toBe(1);
});

test('any leading share of the cards is an even thinning: each height of a crown keeps about its share', () => {
  for (const m of leafMeshes(forest)) {
    const c = m.geometry.getAttribute('aCentre'), n = cards(m.geometry);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < n; k++) { lo = Math.min(lo, c.getY(4 * k)); hi = Math.max(hi, c.getY(4 * k)); }
    const BANDS = 5, inBand = new Array(BANDS).fill(0), keptIn = new Array(BANDS).fill(0);
    for (const share of [0.45, 0.7]) {
      inBand.fill(0);
      keptIn.fill(0);
      const kept = Math.round(n * share);
      for (let k = 0; k < n; k++) {
        const b = Math.min(BANDS - 1, Math.floor(((c.getY(4 * k) - lo) / (hi - lo)) * BANDS));
        inBand[b]++;
        if (k < kept) keptIn[b]++;
      }
      for (let b = 0; b < BANDS; b++) if (inBand[b] >= 20) expect(keptIn[b] / inBand[b], `${m.name} band ${b} at ${share}`).toBeGreaterThan(share - 0.1);
    }
  }
});

test('the sway is tied to the limb: aSway is 0 where a card meets it and never over 1; the wind uniform is the session\'s', () => {
  for (const m of leafMeshes(forest)) {
    const geo = m.geometry, sway = geo.getAttribute('aSway'), centre = geo.getAttribute('aCentre'), pos = geo.getAttribute('position');
    expect(sway.count).toBe(pos.count);
    expect(centre.count).toBe(pos.count);
    for (let k = 0; k < cards(geo); k++) {
      const s = [0, 1, 2, 3].map((j) => sway.getX(4 * k + j));
      expect(Math.min(...s)).toBe(0); // where the card meets its limb
      expect(Math.max(...s)).toBe(1); // its far edge
      // aCentre is the card's own centre, the same at its four corners.
      for (const axis of [0, 1, 2] as const) {
        const get = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => (axis === 0 ? a.getX(i) : axis === 1 ? a.getY(i) : a.getZ(i));
        const mean = [0, 1, 2, 3].reduce((t, j) => t + get(pos, 4 * k + j), 0) / 4;
        for (let j = 0; j < 4; j++) expect(get(centre, 4 * k + j)).toBeCloseTo(mean, 4);
      }
    }
    const sh = patched(material(m));
    expect(sh.uniforms.uTime).toBe(WIND.uTime);
    expect(sh.vertexShader).toContain('float windAt(vec3 p)');
    expect(sh.vertexShader).toMatch(/clamp\(\s*windAt\(/); // at most SWAY m (S10)
    expect(sh.vertexShader).toContain(SWAY.toFixed(3));
    expect(sh.vertexShader).toContain('aSway');
    expect(sh.vertexShader).toContain('aCentre');
    expect(sh.vertexShader).toContain('uCard');
    expect(sh.fragmentShader).not.toContain('gl_FrontFacing ? 1.0 : - 1.0'); // both faces keep the normals given
  }
  expect(SWAY).toBe(0.12);
});

test('the foliage is the mockup\'s material with its own program key; the bark wears the bark set and casts no shadow (P5)', () => {
  const s = new Surfaces('high', null), f = buildForest(s);
  const plain = new THREE.MeshStandardMaterial().customProgramCacheKey();
  const keys = new Set<string>();
  for (const m of leafMeshes(f)) {
    const mat = material(m), set = s.set(m.name.startsWith('trees:pine') ? 'needle' : 'leaf');
    expect(mat.map, m.name).toBe(set.map);
    expect(mat.alphaTest).toBe(0.45);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.vertexColors).toBe(true);
    expect(mat.roughness).toBe(0.78);
    expect(mat.alphaToCoverage).toBe(true);
    expect(mat.customProgramCacheKey()).not.toBe(plain);
    keys.add(mat.customProgramCacheKey());
    expect(m.castShadow).toBe(true);
    expect(m.receiveShadow).toBe(true);
  }
  expect(keys.size).toBe(1); // one patch, one program
  const bark = s.set('bark');
  for (const m of [...barkMeshes(f), stumpMesh(f)]) {
    const mat = material(m);
    expect(mat.map, m.name).toBe(bark.map);
    expect(mat.normalMap).toBe(bark.normalMap);
    expect(mat.roughness).toBe(bark.rough);
    expect(mat.customProgramCacheKey()).toBe(plain); // unpatched: three's standard program
    expect(m.castShadow, m.name).toBe(false);
    expect(m.receiveShadow).toBe(true);
  }
});

test('every instance is tinted ±8 % from the start, so the program never changes in play (P5)', () => {
  const tints = new Set<string>(), c = new THREE.Color();
  for (const m of instanced(forest)) {
    expect(m.instanceColor, m.name).not.toBeNull();
    expect(m.instanceColor!.count, m.name).toBe(m.instanceMatrix.count);
    for (let i = 0; i < m.instanceMatrix.count; i++) {
      m.getColorAt(i, c);
      for (const k of [c.r, c.g, c.b]) {
        expect(k).toBeGreaterThanOrEqual(0.92 - 1e-6);
        expect(k).toBeLessThanOrEqual(1.08 + 1e-6);
      }
      tints.add(c.getHexString());
    }
  }
  expect(tints.size).toBeGreaterThan(50);
});

test('each mesh is culled by a fixed sphere that holds every instance, swaying and at its largest cards (P4)', () => {
  const f = buildForest(new Surfaces('high', null)), grown = LEAF_SHARE.near[1];
  for (const m of instanced(f)) {
    if (!m.frustumCulled) continue;
    expect(m.boundingSphere, m.name).not.toBeNull();
    const sphere = m.boundingSphere!.clone(), leaves = m.name.endsWith(':leaves');
    // Its reach in the shape's own frame: every vertex, a card's corners grown from its centre as on Low.
    const pos = m.geometry.getAttribute('position'), centre = m.geometry.getAttribute('aCentre'), reach = new THREE.Box3(), v = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (leaves) v.sub(c.fromBufferAttribute(centre, i)).multiplyScalar(grown).add(c);
      reach.expandByPoint(v);
    }
    // Every instance it could draw (a stump for every tree in FELL_ORDER): the middle of each side of its reach, swayed SWAY m.
    const mid = reach.getCenter(new THREE.Vector3()), sides = [
      new THREE.Vector3(mid.x, reach.max.y, mid.z), new THREE.Vector3(mid.x, reach.min.y, mid.z), new THREE.Vector3(reach.min.x, mid.y, mid.z),
      new THREE.Vector3(reach.max.x, mid.y, mid.z), new THREE.Vector3(mid.x, mid.y, reach.min.z), new THREE.Vector3(mid.x, mid.y, reach.max.z),
    ];
    for (let i = 0; i < m.instanceMatrix.count; i++) {
      m.getMatrixAt(i, _m);
      for (const p of sides) {
        const at = p.clone().applyMatrix4(_m);
        expect(at.distanceTo(sphere.center) + (leaves ? SWAY : 0), `${m.name} ${i}`).toBeLessThanOrEqual(sphere.radius + 1e-6);
      }
    }
  }
  // Matrices and counts change after build; no sphere does.
  const before = instanced(f).map((m) => m.boundingSphere?.clone() ?? null);
  f.fell(FELL_ORDER.length);
  instanced(f).forEach((m, k) => expect(m.boundingSphere?.equals(before[k]!) ?? before[k] === null, m.name).toBe(true));
  f.fell(0);
});

test('the bark meets itself round every limb and the stump: a whole number of copies round, u up the limb in metres', () => {
  const s = new Surfaces('high', null), metres = s.set('bark').metres, f = buildForest(s);
  for (const m of [...barkMeshes(f), stumpMesh(f)]) {
    const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv'), seen = new Map<string, number[]>();
    const at5 = (x: number) => Math.round(x * 1e5) + 0; // to 10 µm, -0 as 0
    let seams = 0;
    for (let i = 0; i < pos.count; i++) {
      const key = `${at5(pos.getX(i))},${at5(pos.getY(i))},${at5(pos.getZ(i))},${at5(uv.getX(i))}`;
      const at = seen.get(key);
      if (!at) { seen.set(key, [uv.getY(i)]); continue; }
      for (const v of at) {
        const copies = Math.abs(uv.getY(i) - v) / metres;
        if (copies > 1e-4) { seams++; expect(Math.abs(copies - Math.round(copies)), m.name).toBeLessThan(1e-3); }
      }
      at.push(uv.getY(i));
    }
    expect(seams, m.name).toBeGreaterThan(0);
  }
  // The stump's side: u is its height in metres, from its foot.
  const stump = stumpMesh(f).geometry, pos = stump.getAttribute('position'), uv = stump.getAttribute('uv'), nrm = stump.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) if (Math.abs(nrm.getY(i)) < 0.5) expect(uv.getX(i)).toBeCloseTo(pos.getY(i), 5);
});

test('a needle card\'s stem end (row 0, v = 0) is at the trunk; a leaf card is mapped as the look page\'s cards, its v flipped', () => {
  const tree = buildTree('pine', new Surfaces('high', null)), pine = (tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh).geometry;
  const pos = pine.getAttribute('position'), uv = pine.getAttribute('uv');
  for (let k = 0; k < cards(pine); k++) {
    const out = (j: number) => Math.hypot(pos.getX(4 * k + j), pos.getZ(4 * k + j));
    const stem = [0, 1, 2, 3].filter((j) => uv.getY(4 * k + j) === 0), tip = [0, 1, 2, 3].filter((j) => uv.getY(4 * k + j) === 1);
    expect(stem).toHaveLength(2);
    expect(tip).toHaveLength(2);
    expect(Math.max(...stem.map(out))).toBeLessThan(Math.min(...tip.map(out)));
  }
  for (const shape of TREE_SHAPES.filter((t) => t !== 'pine')) {
    const geo = (buildTree(shape, new Surfaces('high', null)).getObjectByName(`trees:${shape}:leaves`) as THREE.InstancedMesh).geometry, luv = geo.getAttribute('uv');
    for (let k = 0; k < cards(geo); k++) {
      // The mockup's quadInto corners (u, v) were (0,0) (1,0) (1,1) (0,1), on a canvas texture that flips v; a DataTexture does not.
      expect([0, 1, 2, 3].map((j) => [luv.getX(4 * k + j), luv.getY(4 * k + j)])).toEqual([[0, 1], [1, 1], [1, 0], [0, 0]]);
    }
  }
});

test('one tree alone, for the probe (P9): two draws, one casting, at the origin, thinned as the forest is', () => {
  for (const shape of TREE_SHAPES) {
    const tree = buildTree(shape, new Surfaces('high', null)), c = drawCost(tree);
    expect(c.draws, shape).toBe(2);
    expect(c.casting, shape).toBe(1);
    expect(c.triangles, shape).toBeGreaterThan(500);
    expect(c.triangles, shape).toBeLessThan(1500);
    for (const m of instanced(tree)) {
      expect(m.count).toBe(1);
      m.getMatrixAt(0, _m);
      expect(_m.equals(new THREE.Matrix4())).toBe(true);
    }
    const leaves = leafMeshes(tree)[0], all = leaves.geometry.index!.count;
    tell(tree, LOW);
    expect(leaves.geometry.drawRange.count / all).toBeCloseTo(LEAF_SHARE.near[0], 1);
    expect(cardScale(tree)).toBe(LEAF_SHARE.near[1]);
  }
});

test('two forests are their own: thinning or felling one leaves the other as it was', () => {
  const a = buildForest(new Surfaces('high', null)), b = buildForest(new Surfaces('high', null));
  tell(a, LOW);
  a.fell(9);
  expect(b.felled).toBe(0);
  expect(cardScale(b)).toBe(1);
  leafMeshes(b).forEach((m) => expect(m.geometry.drawRange.count).toBe(m.geometry.index!.count));
});
