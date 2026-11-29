import * as THREE from 'three';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cellCenter, cellIdx, MID } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { DepthKinds, gameDepth } from '../../../src/render/gfx/depthKinds';
import { ShadowWarm, depthKind } from '../../../src/render/gfx/shadowWarm';
import { HuskHerd, type HerdFigure } from '../../../src/render/husk/herd';
import { buildMazeMeshes } from '../../../src/render/maze';
import { makeTextures } from '../../../src/render/textures';
import { threeOnFakeGl } from '../fakeThree';

// The shadow pass keeps one program a depth material (task alloc): drawn through three's own WebGLRenderer and
// WebGLShadowMap on the fake GL, so what is counted is what three really does. A program lookup is getProgram's
// getParameters, which asks the material for its customProgramCacheKey once: a depth material's lookups are counted there.

/** Put back after each test, the last first. */
const undo: (() => void)[] = [];
afterEach(() => { while (undo.length > 0) undo.pop()!(); });

/**
 * Counts each program lookup of a depth material from now until restored (or the test ends), and the caster drawn at
 * each: three's own (its MeshDepthMaterial's key, the prototype's), and each depth material on a mesh of `scene` now
 * whose key is its own (the game's: the walls' pull, the Husks' rig, the bodies'; and every copy made of one), wrapped
 * one by one (review 1, I2). `drawn`: each caster drawn in the shadow pass meanwhile.
 */
function lookups(scene?: THREE.Object3D) {
  const own = THREE.Material.prototype.customProgramCacheKey;
  let at: THREE.Object3D | null = null;
  const by: (THREE.Object3D | null)[] = [];
  const drawn = new Set<THREE.Object3D>();
  const spy = vi.spyOn(THREE.Material.prototype, 'customProgramCacheKey').mockImplementation(function (this: THREE.Material) {
    if ((this as THREE.MeshDepthMaterial).isMeshDepthMaterial) by.push(at);
    return own.call(this);
  });
  const keys = new Map<THREE.Material, () => string>();
  scene?.traverse((o) => {
    const d = o.customDepthMaterial;
    if (d === undefined || keys.has(d) || !Object.prototype.hasOwnProperty.call(d, 'customProgramCacheKey')) return;
    const key = d.customProgramCacheKey;
    keys.set(d, key);
    d.customProgramCacheKey = function (this: THREE.Material) {
      by.push(at);
      return key.call(this);
    };
  });
  // three calls a caster's onBeforeShadow just before its shadow draw (WebGLShadowMap.renderObject): the caster being drawn.
  const hook = THREE.Object3D.prototype.onBeforeShadow;
  THREE.Object3D.prototype.onBeforeShadow = function (this: THREE.Object3D) { at = this; drawn.add(this); };
  let done = false;
  const restore = (): void => {
    if (done) return;
    done = true;
    spy.mockRestore();
    for (const [d, key] of keys) d.customProgramCacheKey = key;
    THREE.Object3D.prototype.onBeforeShadow = hook;
  };
  undo.push(restore);
  return {
    by,
    drawn,
    /** The depth materials with a key of their own whose lookups are counted. */
    own: keys.size,
    count: () => by.length,
    clear: () => { by.length = 0; },
    restore,
  };
}

/** What a caster's shadow draw drew with: its depth material's program, and the map and alpha test its uniforms held. */
interface Drawn { key: string; map: unknown; alphaTest: unknown; side: THREE.Side; depth: THREE.Material }

/**
 * What each caster draws its shadow with, from now until the test ends: its depth material's program, and the map and
 * alpha test that material's uniforms hold at the draw. three puts them there only when the material or the program
 * changes from the last draw's (WebGLRenderer.setProgram's refreshMaterial), so they are what the GPU is given.
 */
function drawnWith(renderer: THREE.WebGLRenderer): Map<THREE.Object3D, Drawn> {
  const drawn = new Map<THREE.Object3D, Drawn>();
  const after = THREE.Object3D.prototype.onAfterShadow;
  THREE.Object3D.prototype.onAfterShadow = function (this: THREE.Object3D, _r, _o, _c, _s, _g, depth: THREE.Material) {
    const p = renderer.properties.get(depth) as { currentProgram: { cacheKey: string }; uniforms: Record<string, { value: unknown }> };
    drawn.set(this, { key: p.currentProgram.cacheKey, map: p.uniforms.map.value, alphaTest: p.uniforms.alphaTest.value, side: depth.side, depth });
  };
  undo.push(() => { THREE.Object3D.prototype.onAfterShadow = after; });
  return drawn;
}

/**
 * The program three draws `o`'s shadow with alone: a copy of it (its material the same) in a scene of its own, on a
 * renderer of its own, with no depth material of its own, compiled first as the run's is.
 */
function aloneKey(o: THREE.Object3D): string {
  const { renderer: r, scene: s, camera: c } = lit();
  const copy = (o as THREE.Mesh).clone() as THREE.Mesh;
  copy.customDepthMaterial = undefined;
  s.add(copy);
  let key = '';
  r.compile(s, c);
  copy.onAfterShadow = (_r, _o, _c, _s, _g, depth) => { key = (r.properties.get(depth) as { currentProgram: { cacheKey: string } }).currentProgram.cacheKey; };
  r.render(s, c);
  return key;
}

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
    const seen = lookups(scene);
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
    const seen = lookups(scene);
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
    const seen = lookups(scene);
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    expect(seen.count()).toBe(0);
  });

  test('the maze, its near detail, its exit open and six Husks: after the warm draw, frames in play look up no depth program, three\'s nor the game\'s nor a copy\'s (three alone: some, every frame)', () => {
    const alone = maze();
    const seen = lookups(alone.scene);
    alone.renderer.render(alone.scene, alone.camera);
    seen.clear();
    alone.renderer.render(alone.scene, alone.camera);
    expect(seen.count()).toBeGreaterThan(0); // the cause: a gate, the lock slabs, a plinth, the rubble on one material
    seen.restore();
    const { renderer, scene, camera, herd, maze: built } = maze();
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
    // The exit opens in play (hidden at the warm, which draws it all the same): a plain caster on the walls' own depth
    // material, so it draws with a copy of it (review 1, I2).
    built.exitDoorway.visible = true;
    const after = lookups(scene);
    for (let f = 0; f < 3; f++) renderer.render(scene, camera);
    expect(herd.count).toBe(6); // the Husks were drawn, and cast
    expect(after.drawn.has(built.exitDoorway)).toBe(true);
    expect(after.by.map((o) => o?.name)).toEqual([]);
    expect(after.own).toBeGreaterThanOrEqual(3); // the walls' pull, the doorway's copy of it, the Husks' rig: counted too
  });

  test('no two casters whose programs differ (instancing, instance colours, skinning, an alpha test) share a depth material, nor two of three\'s own path whose materials differ; casters of one kind and one material share one', () => {
    const { renderer, scene, camera, gate, slabs, leaves, plaque, rubble, body } = mix();
    const twin = new THREE.Mesh(gate.geometry, gate.material); // gate's material, on another plain caster
    twin.castShadow = true;
    scene.add(twin);
    new ShadowWarm().warm(renderer, scene, camera);
    const depth = (m: THREE.Mesh) => m.customDepthMaterial!;
    const all = [gate, slabs, leaves, plaque, rubble, body];
    expect(new Set(all.map(depth)).size).toBe(all.length);
    expect(depth(plaque)).not.toBe(depth(gate)); // two plain casters, two materials: two (three's own would split them once cut: I1)
    expect(depth(twin)).toBe(depth(gate)); // one material, one kind: one
    for (const m of all) expect((depth(m) as THREE.MeshDepthMaterial).isMeshDepthMaterial).toBe(true);
    const { renderer: r2, scene: s2, camera: c2 } = maze();
    new ShadowWarm().warm(r2, s2, c2);
    const kindOf = (m: THREE.Mesh) => [
      (m as THREE.InstancedMesh).isInstancedMesh === true, !!(m as THREE.InstancedMesh).instanceColor, (m as THREE.SkinnedMesh).isSkinnedMesh === true,
      (Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.alphaTest > 0 || x.alphaToCoverage),
    ].join();
    const kinds = new Map<THREE.Material, string>();
    const sources = new Map<THREE.Material, THREE.Material | THREE.Material[]>(); // three's own path: the material each was made for
    for (const m of casters(s2)) {
      const d = m.customDepthMaterial;
      expect(d, m.name).toBeDefined();
      const k = kinds.get(d!);
      if (k !== undefined) expect(kindOf(m), m.name).toBe(k);
      kinds.set(d!, kindOf(m));
      if (gameDepth(m) !== undefined) continue;
      const source = sources.get(d!);
      if (source !== undefined) expect(m.material, m.name).toBe(source);
      sources.set(d!, m.material);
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
    const drawn = drawnWith(renderer);
    renderer.render(scene, camera);
    expect(drawn.get(leaves)).toMatchObject({ map: card, alphaTest: 0.5, side: THREE.DoubleSide }); // alpha to coverage: three's 0.5
    expect(leaf.alphaTest).toBe(0.45);
    expect(drawn.get(other)).toMatchObject({ map: (other.material as THREE.MeshStandardMaterial).map, alphaTest: 0.3, side: THREE.BackSide });
    // three alone, each caster in a scene of its own on a renderer of its own: the program it draws its shadow with.
    for (const [o, d] of drawn) expect(aloneKey(o), o.name).toBe(d.key);
  });

  // Review 1, I1: what a caster is given is chosen at its warm draw. Its material may change after, in place: each
  // caster's shadow is still drawn as three draws it alone, at every draw, not only from the next warm draw.

  test("two plain casters' materials become cut-outs after the warm, with maps of their own, drawn back to back: each is cut with its own map and alpha test, by the program three gives it alone (I1 (i): one depth material for both kept the first's)", () => {
    const { renderer, scene, camera, gate, plaque } = mix();
    const pair = new THREE.Group(); // the two drawn one after the other in the shadow pass
    pair.add(gate, plaque);
    scene.add(pair);
    renderer.compile(scene, camera);
    new ShadowWarm().warm(renderer, scene, camera);
    const maps = [gate, plaque].map((m) => {
      const stone = m.material as THREE.MeshStandardMaterial, card = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      stone.map = card;
      stone.alphaTest = 0.5;
      stone.needsUpdate = true; // as three asks when a map comes: the caster's own material, not the depth material
      return card;
    });
    const drawn = drawnWith(renderer);
    renderer.render(scene, camera);
    expect(drawn.get(gate)).toMatchObject({ map: maps[0], alphaTest: 0.5 });
    expect(drawn.get(plaque)).toMatchObject({ map: maps[1], alphaTest: 0.5 });
    for (const o of [gate, plaque]) expect(drawn.get(o)!.key, o.name).toBe(aloneKey(o));
  });

  test("a material with an alpha test and no map at the warm gains a map: its shadow is cut by the map, by the program three gives it alone (I1 (ii): the program kept no map)", () => {
    const { renderer, scene, camera, gate } = mix();
    const stone = gate.material as THREE.MeshStandardMaterial;
    stone.alphaTest = 0.5;
    renderer.compile(scene, camera);
    new ShadowWarm().warm(renderer, scene, camera);
    const drawn = drawnWith(renderer);
    renderer.render(scene, camera);
    const before = drawn.get(gate)!.key;
    const card = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    stone.map = card;
    stone.needsUpdate = true;
    renderer.render(scene, camera);
    expect(drawn.get(gate)).toMatchObject({ map: card, alphaTest: 0.5 });
    expect(drawn.get(gate)!.key).not.toBe(before);
    expect(drawn.get(gate)!.key).toBe(aloneKey(gate));
  });

  test("the shadow warm remembers each mesh's kind with its material: one whose kind changes in place (instance colours on one of two instanced casters of one material) is new again, and the next warm draw gives it its new kind's depth material, after which a frame looks nothing up", () => {
    const { renderer, scene, camera, slabs } = mix();
    const twin = new THREE.InstancedMesh(slabs.geometry, slabs.material, 3);
    twin.name = 'twin';
    twin.castShadow = true;
    scene.add(twin);
    const warm = new ShadowWarm();
    renderer.compile(scene, camera);
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    expect(twin.customDepthMaterial).toBe(slabs.customDepthMaterial);
    expect(warm.kinds(renderer, scene)).toEqual([]);
    twin.setColorAt(0, new THREE.Color(1, 0, 0));
    const kind = depthKind(twin);
    expect(warm.kinds(renderer, scene)).toEqual([kind]);
    // Till then the one depth material is switched between the two kinds at each draw: looked up again, never wrong.
    const seen = lookups(scene);
    renderer.render(scene, camera);
    seen.clear();
    renderer.render(scene, camera);
    expect(seen.count()).toBeGreaterThan(0);
    seen.restore();
    expect(warm.warm(renderer, scene, camera, kind)).toBe(true);
    expect(twin.customDepthMaterial).not.toBe(slabs.customDepthMaterial);
    expect(warm.kinds(renderer, scene)).toEqual([]);
    const after = lookups(scene);
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    expect(after.count()).toBe(0);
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

describe('the shadow pass under a light-count change (lightkey, item 2)', () => {
  /** The depth programs three has linked: their keys. */
  const depthKeys = (renderer: THREE.WebGLRenderer): string[] =>
    renderer.info.programs!.map((p) => p.cacheKey).filter((k) => k.startsWith('depth,'));
  /** The key of the program `m` drew with last. */
  const keyOf = (renderer: THREE.WebGLRenderer, m: THREE.Material): string =>
    (renderer.properties.get(m) as { currentProgram: { cacheKey: string } }).currentProgram.cacheKey;

  test("three, pinned: a depth program's key holds the light counts (one first drawn under 8 point lights has another key than one under 9, and one under 9 again the first's), yet a depth material drawn once is never looked up again for a new count alone: only a lookup for another reason (DepthKinds' gaps: a version bump, an object's new kind) keys it under the counts then", () => {
    const { renderer, scene, camera } = lit();
    const points = Array.from({ length: 9 }, () => new THREE.PointLight(0xffaa66, 4, 12));
    scene.add(...points);
    const box = new THREE.BoxGeometry();
    const caster = (): THREE.Mesh => {
      const m = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
      m.castShadow = true;
      m.customDepthMaterial = new THREE.MeshDepthMaterial();
      scene.add(m);
      return m;
    };
    // The shadow pass runs before the frame's lights are set up (WebGLRenderer.render: shadowMap.render, then
    // currentRenderState.setupLights), so a depth program is keyed by the lights of the frame before: one frame first.
    renderer.render(scene, camera);
    const first = caster();
    renderer.render(scene, camera);
    const nine = keyOf(renderer, first.customDepthMaterial!);
    points[8].visible = false;
    const seen = lookups(scene);
    renderer.render(scene, camera);
    renderer.render(scene, camera); // its shadow pass under 8
    expect(seen.count()).toBe(0); // its program stands: needsLights is false for a depth material
    expect(keyOf(renderer, first.customDepthMaterial!)).toBe(nine);
    seen.restore();
    const second = caster(); // a depth material first drawn under 8
    renderer.render(scene, camera);
    expect(keyOf(renderer, second.customDepthMaterial!)).not.toBe(nine); // the counts are in its key
    points[8].visible = true;
    renderer.render(scene, camera);
    const third = caster(); // and one first drawn under 9 again
    renderer.render(scene, camera);
    expect(keyOf(renderer, third.customDepthMaterial!)).toBe(nine); // the first's: the counts were all that differed
  });

  test("after the shadow warm under 9 point lights (the base's 3 and the Husks' 6), a run under 8 finds every caster new (its record is per lights state), and its warm, after the run's compile, links each depth program for 8 (it bumps each depth material it draws, so three looks it up): a lookup in play for another reason then links nothing, and steady frames look nothing up; back at 9 the warm links nothing", () => {
    const { renderer, scene, camera, gate, slabs, leaves, plaque, rubble, body } = mix();
    const points = Array.from({ length: 9 }, () => new THREE.PointLight(0xffaa66, 4, 12));
    scene.add(...points);
    const warm = new ShadowWarm();
    const casters = [...new Set([gate, slabs, leaves, plaque, rubble, body].map(depthKind))];
    // The shadow pass keys a depth program by the lights three set up last (it runs before the frame's setupLights): at
    // a run's start, by its build's compile's.
    renderer.compile(scene, camera);
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    renderer.render(scene, camera);
    const nine = depthKeys(renderer);
    expect(nine.length).toBeGreaterThan(3);
    expect(warm.kinds(renderer, scene, camera)).toEqual([]);
    points[8].removeFromParent(); // a run with one Husk light fewer
    renderer.compile(scene, camera); // its build's compile
    expect(warm.kinds(renderer, scene, camera)).toEqual(casters);
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    const eight = depthKeys(renderer).slice(nine.length);
    expect(eight).toHaveLength(nine.length); // each depth program again, for 8
    expect(eight.filter((k) => nine.includes(k))).toEqual([]);
    expect(warm.kinds(renderer, scene, camera)).toEqual([]);
    const seen = lookups(scene);
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    expect(seen.count()).toBe(0); // a steady frame looks nothing up
    seen.restore();
    gate.customDepthMaterial!.needsUpdate = true; // a lookup in play for another reason (a version bump: an alpha test crossing 0, say)
    renderer.render(scene, camera);
    expect(depthKeys(renderer)).toHaveLength(2 * nine.length); // found: linked in the warm
    scene.add(points[8]); // back at 9
    renderer.compile(scene, camera);
    expect(warm.kinds(renderer, scene, camera)).toEqual(casters); // new for 9 to the record (8's)
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    expect(depthKeys(renderer)).toHaveLength(2 * nine.length); // each found for 9: nothing linked
    const again = lookups(scene);
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    expect(again.count()).toBe(0);
  });
});
