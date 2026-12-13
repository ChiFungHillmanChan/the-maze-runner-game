import * as THREE from 'three';
import { expect, test } from 'vitest';
import { PINE_REACH, TREES, treeKind as layoutKind } from '../../../src/core/baseLayout';
import { FELL_ORDER } from '../../../src/people/duties';
import { LOOK_DEVICE } from '../../../src/dev/look';
import { CUT, LEAF_SHARE, STUMP, SWAY, TREE_SHAPES, TRUNK_R, buildForest, buildTree, treeKind, type Forest } from '../../../src/render/base/trees';
import { presetValues } from '../../../src/render/gfx/settings';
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

test('the foot flares above the soil with irregular ridges and a darker contact band', () => {
  for (const m of barkMeshes(forest)) {
    const pos = m.geometry.getAttribute('position'), col = m.geometry.getAttribute('color');
    const foot: number[] = [], base: number[] = [], shoulder: number[] = [], neck: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) <= 0) {
        foot.push(Math.hypot(pos.getX(i), pos.getZ(i)));
        base.push(col.getY(i));
      } else if (pos.getY(i) < 0.9) {
        shoulder.push(col.getY(i));
        neck.push(pos.getX(i));
      }
    }
    expect(foot.length, m.name).toBe(9); // eight sides and a duplicate at the UV seam
    expect(Math.max(...foot) - Math.min(...foot)).toBeGreaterThan(0.02);
    expect(Math.max(...foot)).toBeLessThanOrEqual(TRUNK_R + 1e-6);
    expect(shoulder.length).toBe(9);
    expect(Math.max(...neck) - Math.min(...neck)).toBeLessThan(2 * TRUNK_R * 0.8);
    expect(Math.max(...base)).toBeLessThan(Math.min(...shoulder));
  }
});

test('the pine clears the ground at its largest card size and its tips pick up more sky than the interior', () => {
  const tree = buildTree('pine', new Surfaces('high', null)), geo = leafMeshes(tree)[0].geometry;
  const pos = geo.getAttribute('position'), centre = geo.getAttribute('aCentre'), uv = geo.getAttribute('uv');
  const col = geo.getAttribute('color'), normal = geo.getAttribute('normal');
  let lowest = Infinity, tip = 0, stem = 0, upTip = 0, upStem = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = centre.getY(i);
    lowest = Math.min(lowest, y + (pos.getY(i) - y) * LEAF_SHARE.near[1]);
    if (uv.getY(i) === 1) { tip += col.getY(i); upTip += normal.getY(i); }
    else { stem += col.getY(i); upStem += normal.getY(i); }
  }
  expect(lowest).toBeGreaterThan(0);
  expect(tip).toBeGreaterThan(1.7 * stem);
  expect(upTip).toBeGreaterThan(upStem);
});

test('both broadleaf crowns retain warmer, brighter upper leaves after thinning', () => {
  for (const mesh of leafMeshes(forest).filter((m) => m.name.includes('broadleaf'))) {
    const colour = mesh.geometry.getAttribute('color'), pos = mesh.geometry.getAttribute('position');
    for (const [share] of [LEAF_SHARE.far, LEAF_SHARE.near]) {
      const count = Math.round(cards(mesh.geometry) * share) * 4;
      const heights = Array.from({ length: count }, (_, i) => pos.getY(i));
      const mid = (Math.max(...heights) + Math.min(...heights)) / 2;
      const bottom = new THREE.Vector3(), top = new THREE.Vector3(), rgb = new THREE.Vector3();
      let above = 0;
      heights.forEach((y, i) => {
        if (y > mid) above++;
        (y > mid ? top : bottom).add(rgb.fromBufferAttribute(colour, i));
      });
      top.divideScalar(above);
      bottom.divideScalar(count - above);
      expect(top.y).toBeGreaterThan(bottom.y * 1.15);
      expect(top.x / top.z).toBeGreaterThan(bottom.x / bottom.z * 1.15);
    }
  }
});

test("the layout's word on the crowns holds for the trees as drawn: a pine's boughs end within PINE_REACH, a broadleaf's leaves are overhead (BG-1)", () => {
  // story/deepSites keeps the sap root out from under the pines by this reach, and counts no broadleaf: both are pinned
  // here to the shapes as built, at every detail's card growth, with the wind's sway, for the thinnest and thickest trunk.
  expect(layoutKind).toBe(treeKind); // one rule for a tree's kind, the layout's: the forest draws what the story reads
  const radii = [Math.min(...TREES.map((t) => t.r)), Math.max(...TREES.map((t) => t.r))];
  const leaves = (shape: (typeof TREE_SHAPES)[number]) => leafMeshes(buildTree(shape, new Surfaces('high', null)))[0].geometry;
  for (const [detail, [, grow]] of Object.entries(LEAF_SHARE)) {
    const pine = leaves('pine'), pos = pine.getAttribute('position'), mid = pine.getAttribute('aCentre');
    let reach = 0;
    for (let i = 0; i < pos.count; i++) {
      reach = Math.max(reach, Math.hypot(mid.getX(i) + (pos.getX(i) - mid.getX(i)) * grow, mid.getZ(i) + (pos.getZ(i) - mid.getZ(i)) * grow));
    }
    expect(reach, detail).toBeGreaterThan(4); // the boughs are long: what hid the root
    for (const r of radii) expect(reach * (r / TRUNK_R) + SWAY, `${detail} r=${r}`).toBeLessThanOrEqual(PINE_REACH * r);
    for (const shape of ['broadleaf1', 'broadleaf2'] as const) {
      const g = leaves(shape), p = g.getAttribute('position'), c = g.getAttribute('aCentre');
      let low = Infinity;
      for (let i = 0; i < p.count; i++) low = Math.min(low, c.getY(i) + (p.getY(i) - c.getY(i)) * grow);
      expect(low * (radii[0] / TRUNK_R) - SWAY, `${shape} ${detail}`).toBeGreaterThan(2.5); // over a standing head, on the smallest tree
    }
  }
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
  // Every leaf of a felled tree is gone too: each shape's leaves draw the same instances as its bark.
  for (const leaves of leafMeshes(forest)) {
    const bark = forest.getObjectByName(leaves.name.replace(':leaves', ':bark')) as THREE.InstancedMesh;
    expect(leaves.count, leaves.name).toBe(bark.count);
    const l = new THREE.Matrix4();
    for (let i = 0; i < leaves.count; i++) {
      leaves.getMatrixAt(i, l);
      bark.getMatrixAt(i, _m);
      expect(l.equals(_m)).toBe(true);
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

test('felling sets each shape\'s count from a table: its felled trees are its last instances, nothing written or uploaded', () => {
  const f = buildForest(new Surfaces('high', null)), at = (x: number, z: number) => `${x.toFixed(4)},${z.toFixed(4)}`;
  // Each tree's shape, read off the instances while all stand.
  const shapeAt = new Map<string, string>();
  for (const m of barkMeshes(f)) for (let i = 0; i < m.count; i++) {
    m.getMatrixAt(i, _m);
    _m.decompose(_p, _q, _s);
    shapeAt.set(at(_p.x, _p.z), m.name);
  }
  const shapeOf = TREES.map((t) => shapeAt.get(at(f32(t.x), f32(t.z)))!);
  const uploads = () => instanced(f).flatMap((m) => [m.instanceMatrix.version, m.instanceColor!.version]);
  const before = uploads();
  for (const k of [1, 6, 40, FELL_ORDER.length, 3, 0, FELL_ORDER.length - 1]) {
    f.fell(k);
    const down = new Set(FELL_ORDER.slice(0, k));
    for (const bark of barkMeshes(f)) {
      const leaves = f.getObjectByName(bark.name.replace(':bark', ':leaves')) as THREE.InstancedMesh;
      expect(bark.count, `${bark.name} at ${k}`).toBe(TREES.filter((_, i) => shapeOf[i] === bark.name && !down.has(i)).length);
      expect(leaves.count).toBe(bark.count);
    }
    // The instances drawn are the trees standing.
    const seen = new Set(placedTrees(f).map((p) => at(p.x, p.z)));
    expect(seen.size).toBe(TREES.length - k);
    TREES.forEach((t, i) => expect(seen.has(at(f32(t.x), f32(t.z)))).toBe(!down.has(i)));
    expect(stumpMesh(f).count).toBe(k);
    expect(uploads()).toEqual(before); // no instance attribute flagged for upload
  }
});

test('the forest\'s triangles at each preset: a pine 960 at High, a broadleaf 1,104; the forest 187,920, 148,680 and 116,100', () => {
  const f = buildForest(new Surfaces('high', null));
  // Each shape: the pine's trunk one tube of 8 sides (96) and its 432 bough cards; a broadleaf's bark 480 and 312 leaf cards.
  for (const shape of TREE_SHAPES) {
    const tree = buildTree(shape, new Surfaces('high', null)), bark = barkMeshes(tree)[0], leaves = leafMeshes(tree)[0];
    expect(bark.geometry.index!.count / 3, shape).toBe(shape === 'pine' ? 96 : 480);
    expect(leaves.geometry.index!.count / 6, shape).toBe(shape === 'pine' ? 432 : 312);
  }
  for (const [preset, want] of [['high', 187_920], ['medium', 148_680], ['low', 116_100]] as const) {
    tell(f, presetValues(preset, LOOK_DEVICE));
    expect(drawCost(f).triangles, preset).toBe(want);
  }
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
    // Four bands, each about a card deep on a broadleaf (its cards' centres span about 4 m; a card is 1.5 to 2.3 m): a tip
    // holds 2 or 3 cards scattered about 1.5 m around it, so a thinner band would weigh which of a tip's cards stays, not the crown.
    const BANDS = 4, inBand = new Array(BANDS).fill(0), keptIn = new Array(BANDS).fill(0);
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
    // windAt held to ±1 (at most SWAY m, S10), and the move taken into the shape's frame: Mᵀ undoes its turn, |M₀|² its scale.
    expect(sh.vertexShader).toMatch(/clamp\(\s*windAt\(\s*swayAt\.xyz\s*\)\s*,\s*-1\.0\s*,\s*1\.0\s*\)/);
    expect(sh.vertexShader).toMatch(/transpose\(\s*swayFrame\s*\)\s*\*\s*swayMove\s*\/\s*max\(\s*dot\(\s*swayFrame\[\s*0\s*\]\s*,\s*swayFrame\[\s*0\s*\]\s*\)\s*,\s*1e-8\s*\)/);
    expect(sh.vertexShader).toContain(SWAY.toFixed(3));
    expect(sh.vertexShader).toContain('aSway');
    expect(sh.vertexShader).toContain('aCentre');
    expect(sh.vertexShader).toContain('uCard');
    expect(sh.fragmentShader).not.toContain('gl_FrontFacing ? 1.0 : - 1.0'); // both faces keep the normals given
    expect(sh.fragmentShader).toContain('#if NUM_DIR_LIGHTS > 0');
    expect(sh.fragmentShader).toContain('reflectedLight.directDiffuse *=');
    expect(sh.fragmentShader).not.toMatch(/texture(Lod)?\(/);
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
  // The stump's side: u is its height in metres, from its foot; two copies round, as the trunk's foot.
  const stump = stumpMesh(f).geometry, pos = stump.getAttribute('position'), uv = stump.getAttribute('uv'), nrm = stump.getAttribute('normal');
  let round = 0;
  for (let i = 0; i < pos.count; i++) if (Math.abs(nrm.getY(i)) < 0.5) {
    expect(uv.getX(i)).toBeCloseTo(pos.getY(i), 5);
    round = Math.max(round, uv.getY(i));
  }
  expect(round / metres).toBeCloseTo(2, 5);
  // The copies round a limb are the mockup's, max(1, round(8 r)) at its foot: the trunk's foot (u = 0) takes 2.
  expect(Math.max(1, Math.round(TRUNK_R * 8))).toBe(2);
  for (const shape of TREE_SHAPES) {
    const geo = barkMeshes(buildTree(shape, s))[0].geometry, tv = geo.getAttribute('uv');
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < tv.count; i++) if (tv.getX(i) === 0) { lo = Math.min(lo, tv.getY(i)); hi = Math.max(hi, tv.getY(i)); }
    expect((hi - lo) / metres, shape).toBeCloseTo(2, 5);
  }
});

/** The edges of `geo`'s triangles that only one triangle has, its vertices welded by place (to 10 µm): where it is open. */
function openEdges(geo: THREE.BufferGeometry): [THREE.Vector3, THREE.Vector3][] {
  const pos = geo.getAttribute('position'), idx = geo.index!, at5 = (x: number) => Math.round(x * 1e5) + 0;
  const key = (i: number) => `${at5(pos.getX(i))},${at5(pos.getY(i))},${at5(pos.getZ(i))}`;
  const seen = new Map<string, { n: number; a: number; b: number }>();
  for (let t = 0; t < idx.count; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx.getX(t + e), b = idx.getX(t + ((e + 1) % 3)), ka = key(a), kb = key(b), k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    const s = seen.get(k);
    if (s) s.n++;
    else seen.set(k, { n: 1, a, b });
  }
  const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  return [...seen.values()].filter((s) => s.n === 1).map((s) => [v(s.a), v(s.b)]);
}

test('every trunk and limb is one tube, closed at its joints: each segment\'s end ring is the next one\'s start (I1)', () => {
  // Welded by place, a tube is open only at its two ends' rings: a pine's trunk one tube of 8 sides; a broadleaf's trunk
  // (8), its 4 limbs (6) and their 12 branches (4). Segments drawn apart would each be open at both ends.
  const tubes: Record<string, number[]> = { pine: [8], broadleaf: [8, 6, 6, 6, 6, ...new Array(12).fill(4)] };
  for (const shape of TREE_SHAPES) {
    const geo = barkMeshes(buildTree(shape, new Surfaces('high', null)))[0].geometry, open = openEdges(geo);
    expect(open.length, shape).toBe(2 * tubes[shape === 'pine' ? 'pine' : 'broadleaf'].reduce((a, b) => a + b, 0));
    if (shape !== 'pine') continue;
    // The pine's trunk is open at its foot and its top, nowhere between.
    for (const [a, b] of open) for (const p of [a, b]) expect(p.y < 0.01 || p.y > 11.99, `${p.y}`).toBe(true);
  }
});

test('the stump\'s cut face is pale: its colour 32-bit floats, not normalised, CUT over its top and the bark\'s own on its side', () => {
  const geo = stumpMesh(forest).geometry, col = geo.getAttribute('color') as THREE.BufferAttribute, nrm = geo.getAttribute('normal');
  expect(col.array).toBeInstanceOf(Float32Array);
  expect(col.normalized).toBe(false);
  expect(Math.min(...CUT)).toBeGreaterThan(1); // over 1: paler than the bark's own colour
  let top = 0;
  for (let i = 0; i < col.count; i++) {
    const cut = nrm.getY(i) > 0.99;
    if (cut) top++;
    expect([col.getX(i), col.getY(i), col.getZ(i)]).toEqual((cut ? CUT : [1, 1, 1]).map(f32));
  }
  expect(top).toBe(36); // 12 wedges, three corners each
});

test('a needle card\'s stem end (row 0, v = 0) is at the trunk; a leaf card is mapped as the mockup\'s quadInto', () => {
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
      // The mockup's quadInto corners (u, v): both its foliage textures and these sets are DataTextures, row 0 at v = 0.
      expect([0, 1, 2, 3].map((j) => [luv.getX(4 * k + j), luv.getY(4 * k + j)])).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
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
