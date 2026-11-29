import * as THREE from 'three';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cellCenter, cellIdx, MID } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { DepthKinds } from '../../../src/render/gfx/depthKinds';
import { ShadowWarm, depthKind } from '../../../src/render/gfx/shadowWarm';
import { HuskHerd, type HerdFigure } from '../../../src/render/husk/herd';
import { buildMazeMeshes } from '../../../src/render/maze';
import { makeTextures } from '../../../src/render/textures';
import { threeOnFakeGl } from '../fakeThree';

// The shadow pass keeps one program a depth material (task alloc): drawn through three's own WebGLRenderer and
// WebGLShadowMap on the fake GL, so what is counted is what three really does. A program lookup is getProgram's
// getParameters, which asks the material for its customProgramCacheKey once: a depth material's lookups are counted there.

/** Counts each program lookup of a depth material from now until the spy is restored, and the caster drawn at each. */
function lookups() {
  const own = THREE.Material.prototype.customProgramCacheKey;
  let at: THREE.Object3D | null = null;
  const by: (THREE.Object3D | null)[] = [];
  const spy = vi.spyOn(THREE.Material.prototype, 'customProgramCacheKey').mockImplementation(function (this: THREE.Material) {
    if ((this as THREE.MeshDepthMaterial).isMeshDepthMaterial) by.push(at);
    return own.call(this);
  });
  // three calls a caster's onBeforeShadow just before its shadow draw (WebGLShadowMap.renderObject): the caster being drawn.
  const hook = THREE.Object3D.prototype.onBeforeShadow;
  THREE.Object3D.prototype.onBeforeShadow = function (this: THREE.Object3D) { at = this; };
  return {
    by,
    count: () => by.length,
    clear: () => { by.length = 0; },
    restore: () => { spy.mockRestore(); THREE.Object3D.prototype.onBeforeShadow = hook; },
  };
}

let restore: (() => void) | null = null;
afterEach(() => { restore?.(); restore = null; });

/** A renderer with the shadows on, as the game's (PCF), and a scene lit by a casting sun whose shadow camera takes it all in. */
function lit() {
  const renderer = threeOnFakeGl();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.position.set(0, 400, 0);
  Object.assign(sun.shadow.camera, { left: -500, right: 500, top: 500, bottom: -500, far: 1000 });
  scene.add(sun, sun.target, camera);
  return { renderer, scene, camera, sun };
}

/**
 * The mix W1 saw, in the order that switches the one depth material most: a plain caster, an instanced one, an
 * alpha-tested instanced one (the ivy leaves: a map, a cut, alpha to coverage), a second plain one, an instanced one with
 * instance colours (the rubble), a skinned one, and a mesh that takes shadows only.
 */
function mix() {
  const l = lit(), box = new THREE.BoxGeometry(), card = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const cast = <T extends THREE.Mesh>(m: T, name: string): T => { m.name = name; m.castShadow = true; l.scene.add(m); return m; };
  const gate = cast(new THREE.Mesh(box, new THREE.MeshStandardMaterial()), 'gate');
  const slabs = cast(new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial(), 3), 'slabs');
  const leaf = new THREE.MeshStandardMaterial({ map: card, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide });
  const leaves = cast(new THREE.InstancedMesh(box, leaf, 3), 'leaves');
  const plaque = cast(new THREE.Mesh(box, new THREE.MeshStandardMaterial()), 'plaque');
  const rubble = cast(new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial(), 3), 'rubble');
  rubble.setColorAt(0, new THREE.Color(1, 1, 1));
  const skin = box.clone(), n = skin.getAttribute('position').count;
  skin.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  skin.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(0.25), 4));
  const body = cast(new THREE.SkinnedMesh(skin, new THREE.MeshStandardMaterial()), 'body');
  body.bind(new THREE.Skeleton([new THREE.Bone()]));
  const floor = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
  floor.receiveShadow = true;
  l.scene.add(floor);
  return { ...l, gate, slabs, leaves, plaque, rubble, body, floor, leaf, card };
}

/** The maze as the run builds it (seed 7), its near detail filled about a cell, and the Husk herd with six figures up. */
function maze() {
  const l = lit(), world = createWorld(7), m = buildMazeMeshes(world, makeTextures());
  l.scene.add(m.group);
  const at = cellCenter(cellIdx(MID + 2, MID + 5));
  m.near.eye(at.x, at.z);
  const figures: HerdFigure[] = [];
  for (let i = 0; i < 6; i++) figures.push({ shown: true, x: at.x + i, z: at.z, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.82, clock: 1 });
  const herd = new HuskHerd(8, () => figures);
  l.scene.add(herd.root);
  return { ...l, maze: m, herd };
}

/** Every mesh that casts, in the scene's order. */
function casters(scene: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.castShadow && o.visible) out.push(o as THREE.Mesh); });
  return out;
}

describe('the shadow pass keeps one program a depth material (task alloc)', () => {
  test('three alone (no warm): its one depth material is switched between kinds, and a steady frame looks programs up again (the cause, pinned)', () => {
    const { renderer, scene, camera } = mix();
    const seen = lookups();
    restore = seen.restore;
    renderer.render(scene, camera);
    seen.clear();
    renderer.render(scene, camera);
    // Each switch between a plain caster and an instanced one (instancing, instance colours, skinning) looks it up again.
    expect(seen.count()).toBeGreaterThan(0);
  });

  test('the shadow warm builds the new depth programs: after its draw, each caster has its kind\'s depth material, its program built, and a frame in play looks up none, the first and the second (the mix W1 saw)', () => {
    const { renderer, scene, camera } = mix();
    const warm = new ShadowWarm();
    const before = casters(scene).map(depthKind);
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    for (const m of casters(scene)) {
      expect(m.customDepthMaterial, m.name).toBeDefined();
      expect((renderer.properties.get(m.customDepthMaterial!) as { currentProgram?: unknown }).currentProgram, m.name).toBeDefined();
    }
    expect(casters(scene).map(depthKind)).toEqual(before); // a kind is the same before and after its depth material is given
    const seen = lookups();
    restore = seen.restore;
    renderer.render(scene, camera);
    expect(seen.by.map((o) => o?.name)).toEqual([]);
    renderer.render(scene, camera);
    expect(seen.by.map((o) => o?.name)).toEqual([]);
  });

  test('after the warm draws a kind at a time (the warm in play), a frame looks up no depth program either', () => {
    const { renderer, scene, camera } = mix();
    const warm = new ShadowWarm();
    const kinds = warm.kinds(renderer, scene);
    expect(kinds.length).toBeGreaterThan(3);
    for (const k of kinds) expect(warm.warm(renderer, scene, camera, k)).toBe(true);
    const seen = lookups();
    restore = seen.restore;
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    expect(seen.count()).toBe(0);
  });

  test('the maze, its near detail and six Husks: after the warm draw, frames in play look up no depth program (three alone: some, every frame)', () => {
    const alone = maze();
    const seen = lookups();
    restore = seen.restore;
    alone.renderer.render(alone.scene, alone.camera);
    seen.clear();
    alone.renderer.render(alone.scene, alone.camera);
    expect(seen.count()).toBeGreaterThan(0); // the cause: a gate, the lock slabs, a plinth, the rubble on one material
    seen.restore();
    const { renderer, scene, camera, herd } = maze();
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
    const after = lookups();
    restore = after.restore;
    for (let f = 0; f < 3; f++) renderer.render(scene, camera);
    expect(herd.count).toBe(6); // the Husks were drawn, and cast
    expect(after.by.map((o) => o?.name)).toEqual([]);
  });

  test('no two casters whose programs differ (instancing, instance colours, skinning, an alpha test) share a depth material; same-kind casters share one', () => {
    const { renderer, scene, camera, gate, slabs, leaves, plaque, rubble, body } = mix();
    new ShadowWarm().warm(renderer, scene, camera);
    const depth = (m: THREE.Mesh) => m.customDepthMaterial!;
    const all = [gate, slabs, leaves, rubble, body];
    expect(new Set(all.map(depth)).size).toBe(all.length);
    expect(depth(plaque)).toBe(depth(gate)); // two plain casters: one material
    for (const m of all) expect((depth(m) as THREE.MeshDepthMaterial).isMeshDepthMaterial).toBe(true);
    const { renderer: r2, scene: s2, camera: c2 } = maze();
    new ShadowWarm().warm(r2, s2, c2);
    const kindOf = (m: THREE.Mesh) => [
      (m as THREE.InstancedMesh).isInstancedMesh === true, !!(m as THREE.InstancedMesh).instanceColor, (m as THREE.SkinnedMesh).isSkinnedMesh === true,
      (Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.alphaTest > 0 || x.alphaToCoverage),
    ].join();
    const kinds = new Map<THREE.Material, string>();
    for (const m of casters(s2)) {
      const d = m.customDepthMaterial;
      expect(d, m.name).toBeDefined();
      const k = kinds.get(d!);
      if (k !== undefined) expect(kindOf(m), m.name).toBe(k);
      kinds.set(d!, kindOf(m));
    }
  });

  test("the shadow looks the same: a cut-out's depth material is its own (as three's _materialCache gives), and at its draw carries the leaf's map, alpha test and side; every caster draws with the program three draws it with alone", () => {
    const { renderer, scene, camera, leaves, leaf, card } = mix();
    // A program's key holds the lights' count, and three's render draws the shadow pass before it sets up this frame's
    // lights: the run's compile, before its warm draw, has set them up, as here and on three's own below.
    renderer.compile(scene, camera);
    new ShadowWarm().warm(renderer, scene, camera);
    // A second leaf material (another card) on another instanced mesh: a depth material of its own, never the first's.
    const other = new THREE.InstancedMesh(leaves.geometry, new THREE.MeshStandardMaterial({ map: new THREE.DataTexture(new Uint8Array(4), 1, 1), alphaTest: 0.3 }), 2);
    other.castShadow = true;
    scene.add(other);
    new ShadowWarm().warm(renderer, scene, camera);
    expect(other.customDepthMaterial).not.toBe(leaves.customDepthMaterial);
    // What each caster draws with in a frame in play: its depth material's program and the uniforms three put on it.
    const drawn = new Map<THREE.Object3D, { key: string; map: unknown; alphaTest: number; side: THREE.Side }>();
    const after = THREE.Object3D.prototype.onAfterShadow;
    THREE.Object3D.prototype.onAfterShadow = function (this: THREE.Object3D, _r, _o, _c, _s, _g, depth: THREE.Material) {
      const p = (renderer.properties.get(depth) as { currentProgram: { cacheKey: string } }).currentProgram;
      drawn.set(this, { key: p.cacheKey, map: (depth as THREE.MeshDepthMaterial).map, alphaTest: depth.alphaTest, side: depth.side });
    };
    restore = () => { THREE.Object3D.prototype.onAfterShadow = after; };
    renderer.render(scene, camera);
    expect(drawn.get(leaves)).toMatchObject({ map: card, alphaTest: 0.5, side: THREE.DoubleSide }); // alpha to coverage: three's 0.5
    expect(leaf.alphaTest).toBe(0.45);
    expect(drawn.get(other)).toMatchObject({ map: (other.material as THREE.MeshStandardMaterial).map, alphaTest: 0.3, side: THREE.BackSide });
    // three alone, each caster in a scene of its own on a renderer of its own: the program it draws its shadow with.
    for (const [o, d] of drawn) {
      const { renderer: r, scene: s, camera: c } = lit();
      const parent = o.parent!;
      const copy = (o as THREE.Mesh).clone() as THREE.Mesh;
      copy.customDepthMaterial = undefined;
      s.add(copy);
      let key = '';
      r.compile(s, c);
      copy.onAfterShadow = (_r, _o, _c, _s, _g, depth) => { key = (r.properties.get(depth) as { currentProgram: { cacheKey: string } }).currentProgram.cacheKey; };
      r.render(s, c);
      expect(key, o.name).toBe(d.key);
      expect(o.parent).toBe(parent);
    }
  });

  test("a caster that names its own depth material keeps it (the walls' pull, the Husks' rig); one of another kind on the same material gets a copy with the same shader and key, its uniforms the same objects", () => {
    const { renderer } = lit();
    const kinds = new DepthKinds(), box = new THREE.BoxGeometry(), stone = new THREE.MeshStandardMaterial();
    const pull = { value: 1 };
    const wallDepth = new THREE.MeshDepthMaterial();
    wallDepth.customProgramCacheKey = () => 'mz:depth';
    wallDepth.onBeforeCompile = (shader) => { shader.uniforms.uPull = pull; };
    const walls = new THREE.InstancedMesh(box, stone, 4), more = new THREE.InstancedMesh(box, stone, 4), doorway = new THREE.Mesh(box, stone);
    walls.setColorAt(0, new THREE.Color());
    more.setColorAt(0, new THREE.Color());
    for (const m of [walls, more, doorway]) m.customDepthMaterial = wallDepth;
    for (const m of [walls, more, doorway]) kinds.give(m, renderer);
    expect(walls.customDepthMaterial).toBe(wallDepth);
    expect(more.customDepthMaterial).toBe(wallDepth);
    const copy = doorway.customDepthMaterial as THREE.MeshDepthMaterial;
    expect(copy).not.toBe(wallDepth);
    expect([copy.isMeshDepthMaterial, copy.depthPacking, copy.customProgramCacheKey(), copy.onBeforeCompile]).toEqual([true, wallDepth.depthPacking, 'mz:depth', wallDepth.onBeforeCompile]);
    const shader = { uniforms: {} as Record<string, unknown> } as unknown as THREE.WebGLProgramParametersWithUniforms;
    copy.onBeforeCompile(shader, renderer);
    expect(shader.uniforms.uPull).toBe(pull);
    // Given again: the same answer. And when the game's own is disposed, so is the copy made from it.
    kinds.give(doorway, renderer);
    expect(doorway.customDepthMaterial).toBe(copy);
    const disposed = vi.fn();
    copy.addEventListener('dispose', disposed);
    wallDepth.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
  });

  test('a material of its own (a cut-out) is disposed with the material it was made for; a mesh whose groups want different ones is left as it is', () => {
    const { renderer } = lit();
    const kinds = new DepthKinds(), box = new THREE.BoxGeometry();
    const leaf = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), alphaTest: 0.5 });
    const leaves = new THREE.Mesh(box, leaf);
    kinds.give(leaves, renderer);
    const own = leaves.customDepthMaterial!;
    const disposed = vi.fn();
    own.addEventListener('dispose', disposed);
    leaf.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
    const both = new THREE.Mesh(box, [new THREE.MeshStandardMaterial(), leaf]);
    kinds.give(both, renderer);
    expect(both.customDepthMaterial).toBeUndefined(); // three's own, a group at a time, as before
  });
});
