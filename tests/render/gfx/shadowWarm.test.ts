import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { MID, cellCenter, cellIdx } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { createBeyond } from '../../../src/render/beyond';
import { ShadowWarm, WARM_LAYER, castsInTurn, depthKind } from '../../../src/render/gfx/shadowWarm';
import { HuskPool } from '../../../src/render/husk';
import { HuskHerd } from '../../../src/render/husk/herd';
import { buildHideVeil } from '../../../src/render/props';
import { createShaft } from '../../../src/render/shaft';
import { StoryPropsView } from '../../../src/render/storyProps';
import { makeTextures } from '../../../src/render/textures';
import type { PropView } from '../../../src/story/beat';

/** Whether `o` and every ancestor of it are shown. */
const shown = (o: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
  return true;
};

/** Every object's flags the warm draw may touch, and its layers, in traversal order. */
function flags(root: THREE.Object3D): { name: string; visible: boolean; castShadow: boolean; receiveShadow: boolean; frustumCulled: boolean; mask: number }[] {
  const out: ReturnType<typeof flags> = [];
  root.traverse((o) => out.push({ name: o.name || o.type, visible: o.visible, castShadow: o.castShadow, receiveShadow: o.receiveShadow, frustumCulled: o.frustumCulled, mask: o.layers.mask }));
  return out;
}

/** A renderer stub: the shadow map's switch, the render target in use, and each render's view of the scene as it was drawn. */
function stub(enabled = true) {
  let target: THREE.WebGLRenderTarget | null = null;
  const shadowMap = { enabled, needsUpdate: false };
  const drawn: { target: THREE.WebGLRenderTarget | null; due: boolean; cameraMask: number; meshes: { o: THREE.Mesh; shown: boolean; casts: boolean; culled: boolean; seen: boolean; count?: number }[]; lights: { o: THREE.Light; shown: boolean; seen: boolean; shadowMask: number | null }[] }[] = [];
  let fail = false;
  const renderer = {
    shadowMap,
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    render(scene: THREE.Scene, camera: THREE.Camera) {
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld(); // as three's render begins: the Husk herd counts its figures here
      const meshes: (typeof drawn)[number]['meshes'] = [];
      const lights: (typeof drawn)[number]['lights'] = [];
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        // The shadow pass calls a caster's onBeforeShadow before its draw (three's WebGLShadowMap.renderObject).
        if (m.isMesh && shown(o) && o.castShadow) o.onBeforeShadow(renderer as never, scene, camera, camera, m.geometry, m.material as THREE.Material, null as never);
        if (m.isMesh) meshes.push({ o: m, shown: shown(o), casts: o.castShadow, culled: o.frustumCulled, seen: o.layers.test(camera.layers), count: (o as Partial<THREE.InstancedMesh>).count });
        else if ((o as THREE.Light).isLight) {
          const shadow = (o as THREE.Light & { shadow?: THREE.LightShadow }).shadow;
          lights.push({ o: o as THREE.Light, shown: shown(o), seen: o.layers.test(camera.layers), shadowMask: shadow ? shadow.camera.layers.mask : null });
        }
      });
      drawn.push({ target, due: shadowMap.needsUpdate, cameraMask: camera.layers.mask, meshes, lights });
      if (fail) throw new Error('the draw failed');
    },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, drawn, shadowMap, failNext: () => { fail = true; } };
}

/**
 * A small scene: a wall, a hidden page, a hidden pool holding a skinned figure, a crowd and a light, the sun and the sky's
 * light. Every mesh in it casts (the warm draw passes over one that does not: jtidy item 9, castersAnd below).
 */
function smallScene() {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry(), mat = new THREE.MeshStandardMaterial();
  const wall = new THREE.Mesh(box, mat);
  wall.name = 'wall';
  wall.castShadow = wall.receiveShadow = true; // as the maze's walls
  const page = new THREE.Mesh(box, mat);
  page.name = 'page';
  page.castShadow = true;
  page.visible = false;
  const pool = new THREE.Group();
  pool.name = 'pool';
  pool.visible = false;
  const figure = new THREE.SkinnedMesh(box, mat);
  figure.name = 'figure';
  figure.castShadow = true;
  const crowd = new THREE.InstancedMesh(box, mat, 4);
  crowd.name = 'crowd';
  crowd.castShadow = true;
  const core = new THREE.PointLight(0xff0000, 0);
  core.name = 'core';
  pool.add(figure, crowd, core);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.name = 'sun';
  sun.castShadow = true;
  const hemi = new THREE.HemisphereLight();
  hemi.name = 'hemi';
  const camera = new THREE.PerspectiveCamera();
  scene.add(wall, page, pool, sun, sun.target, hemi, camera);
  return { scene, camera, wall, page, pool, figure, crowd, core, sun, hemi };
}

describe('the shadow pass\'s warm draw (R3-15)', () => {
  /** Two kinds of caster and a mesh that only takes shadows, under the sun: each new. */
  function castersAnd(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; sun: THREE.DirectionalLight; rock: THREE.Mesh; body: THREE.SkinnedMesh; ground: THREE.Mesh } {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), box = new THREE.BoxGeometry();
    const rock = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
    rock.name = 'rock';
    rock.castShadow = true;
    const body = new THREE.SkinnedMesh(box, new THREE.MeshStandardMaterial());
    body.name = 'body';
    body.bind(new THREE.Skeleton([new THREE.Bone()]));
    body.castShadow = true;
    const ground = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
    ground.name = 'ground';
    ground.receiveShadow = true; // takes shadows, casts none
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    scene.add(rock, body, ground, sun, camera);
    return { scene, camera, sun, rock, body, ground };
  }

  test("item 9 (jtidy): a mesh that casts no shadow now is no kind and is not drawn (its depth program would be built for nothing), and stays new: once it casts, it is a kind of its own and is drawn", () => {
    const { scene, camera, body, ground } = castersAnd();
    const { renderer, drawn } = stub();
    const w = new ShadowWarm();
    body.castShadow = false; // a caster this tier never draws
    expect(w.kinds(renderer, scene)).toEqual([depthKind(scene.getObjectByName('rock') as THREE.Mesh)]);
    expect(w.warm(renderer, scene, camera)).toBe(true);
    const casts = (d: (typeof drawn)[number]): string[] => d.meshes.filter((m) => m.casts).map((m) => m.o.name);
    expect(casts(drawn[0])).toEqual(['rock']); // the ground and the body cast nothing in it
    expect([body.castShadow, ground.castShadow]).toEqual([false, false]);
    expect(w.kinds(renderer, scene)).toEqual([]);
    expect(w.warm(renderer, scene, camera)).toBe(false); // nothing new that casts: no draw
    body.castShadow = true; // it casts now (the tier went up)
    expect(w.kinds(renderer, scene)).toEqual([depthKind(body)]); // new still: never drawn
    expect(w.warm(renderer, scene, camera, depthKind(body))).toBe(true);
    expect(casts(drawn[1])).toEqual(['rock', 'body']); // the rock casts as ever; the body is the draw's new one
    expect(w.kinds(renderer, scene)).toEqual([]);
  });

  test("lightkey (review 1, M1): the record is per lights state too: a light-count change makes every caster new, and the warm bumps each depth material it draws once, so three looks its program up under the new counts in the warm; under the lights it was drawn under, a new caster of its kind bumps nothing; a change that leaves the lights state as it is makes nothing new", () => {
    const { scene, camera, rock, body } = castersAnd();
    const { renderer, drawn } = stub();
    const w = new ShadowWarm();
    expect(w.warm(renderer, scene, camera)).toBe(true);
    const rockDepth = rock.customDepthMaterial!, bodyDepth = body.customDepthMaterial!;
    const versions = (): number[] => [rockDepth.version, bodyDepth.version];
    const was = versions();
    const lamp = new THREE.PointLight(0xffaa66, 4, 12);
    lamp.layers.set(2); // on a layer the camera does not see: not the frame's
    scene.add(lamp);
    expect(w.kinds(renderer, scene, camera)).toEqual([]);
    lamp.layers.set(0);
    expect(w.kinds(renderer, scene, camera)).toEqual([depthKind(rock), depthKind(body)]); // a light more: every caster new
    expect(w.kinds(renderer, scene)).toEqual([depthKind(rock), depthKind(body)]); // without the camera: the lights on layer 0
    const twin = new THREE.Mesh(rock.geometry, rock.material); // a second rock: the rock's kind, its depth material
    twin.castShadow = true;
    scene.add(twin);
    expect(w.warm(renderer, scene, camera)).toBe(true);
    expect(drawn).toHaveLength(2);
    expect(twin.customDepthMaterial).toBe(rockDepth);
    expect(versions()).toEqual([was[0] + 1, was[1] + 1]); // each once, the rock's for two casters
    expect(w.kinds(renderer, scene, camera)).toEqual([]);
    const third = new THREE.Mesh(rock.geometry, rock.material);
    third.castShadow = true;
    scene.add(third);
    expect(w.warm(renderer, scene, camera)).toBe(true); // new, never drawn
    expect(versions()).toEqual([was[0] + 1, was[1] + 1]); // its kind's depth material stands for these lights: no bump
    lamp.color.set(0x33ff66);
    lamp.intensity = 40;
    lamp.position.set(3, 1, 2);
    expect(w.kinds(renderer, scene, camera)).toEqual([]);
    expect(w.warm(renderer, scene, camera)).toBe(false);
    expect(drawn).toHaveLength(3);
  });

  test("item 9 (jtidy): a mesh its owner casts in turn (castsInTurn: the people, the nearest few on High) is drawn while its owner says it may cast, casting for the draw and put back, though it casts nothing this frame; while it may not, it is no kind and stays new", () => {
    const { scene, camera, body } = castersAnd();
    const { renderer, drawn } = stub();
    const w = new ShadowWarm();
    let may = false;
    body.castShadow = false; // its owner's frame: nobody near
    castsInTurn(body, () => may);
    w.warm(renderer, scene, camera); // the rock
    expect(drawn[0].meshes.find((m) => m.o === body)!.casts).toBe(false);
    expect(w.kinds(renderer, scene)).toEqual([]);
    may = true; // High: it may cast, though nobody is near yet
    expect(w.kinds(renderer, scene)).toEqual([depthKind(body)]);
    expect(w.warm(renderer, scene, camera)).toBe(true);
    expect(drawn[1].meshes.find((m) => m.o === body)!.casts).toBe(true); // cast for the draw
    expect(body.castShadow).toBe(false); // and put back: its owner's
    expect(w.kinds(renderer, scene)).toEqual([]);
    may = false; // and back down: nothing new
    expect(w.warm(renderer, scene, camera)).toBe(false);
  });

  test("item 9b (jtidy): castsInTurn's handle says when the mesh's depth is built: warmed from the first warm draw that draws it, and for good (a switch down and back up warms nothing again); never while it is passed over, by a draw of another kind, or by a draw that throws", () => {
    const { scene, camera, rock, body } = castersAnd();
    const { renderer, drawn, failNext } = stub();
    const w = new ShadowWarm();
    let may = false;
    body.castShadow = false;
    const turn = castsInTurn(body, () => may);
    expect(turn.warmed).toBe(false);
    w.warm(renderer, scene, camera); // the rock; the body may not cast: passed over
    expect(turn.warmed).toBe(false);
    may = true;
    w.warm(renderer, scene, camera, depthKind(rock)); // nothing of the rock's kind is new: no draw
    rock.material = new THREE.MeshStandardMaterial(); // the rock new again, its kind drawn alone
    expect(w.warm(renderer, scene, camera, depthKind(rock))).toBe(true);
    expect(turn.warmed).toBe(false); // a draw of another kind
    failNext();
    expect(() => w.warm(renderer, scene, camera)).toThrow('the draw failed');
    expect(turn.warmed).toBe(false); // a draw that throws builds nothing to count on
    const ok = stub();
    expect(w.warm(ok.renderer, scene, camera)).toBe(true);
    expect(turn.warmed).toBe(true); // drawn: its depth program is built
    may = false; // a switch down
    expect([w.warm(ok.renderer, scene, camera), turn.warmed]).toEqual([false, true]);
    may = true; // and back up: nothing new to draw, and still warmed
    expect([w.kinds(ok.renderer, scene), w.warm(ok.renderer, scene, camera), turn.warmed]).toEqual([[], false, true]);
    expect([drawn.length, ok.drawn.length]).toEqual([3, 1]); // the rock's two and the one that threw; the body's
  });

  test("item 9 (jtidy): with no light shown that casts (none draws a shadow map), nothing is a kind and nothing is drawn or marked; once one casts, the new meshes are", () => {
    const { scene, camera, sun, rock, body } = castersAnd();
    const { renderer, drawn } = stub();
    const w = new ShadowWarm();
    sun.castShadow = false;
    expect([w.kinds(renderer, scene), w.warm(renderer, scene, camera), drawn.length]).toEqual([[], false, 0]);
    sun.castShadow = true;
    sun.visible = false; // a light not shown is kept out of the warm draw: it draws no shadow map in it
    expect([w.kinds(renderer, scene), w.warm(renderer, scene, camera), drawn.length]).toEqual([[], false, 0]);
    sun.visible = true;
    expect(w.kinds(renderer, scene)).toEqual([depthKind(rock), depthKind(body)]);
    expect(w.warm(renderer, scene, camera)).toBe(true);
  });

  test('one draw, offscreen, with every mesh shown, casting and unculled, and the shadow map due; the main pass sees none of them', () => {
    const { scene, camera, sun, hemi, core } = smallScene();
    const { renderer, drawn } = stub();
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
    expect(drawn).toHaveLength(1);
    const [d] = drawn;
    expect(d.target).not.toBeNull(); // never the canvas
    expect([d.target!.width, d.target!.height]).toEqual([1, 1]);
    expect(d.due).toBe(true);
    expect(d.meshes.map((m) => m.o.name)).toEqual(['wall', 'page', 'figure', 'crowd']);
    for (const m of d.meshes) expect([m.o.name, m.shown, m.casts, m.culled, m.seen]).toEqual([m.o.name, true, true, false, false]);
    expect(d.cameraMask).toBe(1 << WARM_LAYER);
    const light = (l: THREE.Light) => d.lights.find((x) => x.o === l)!;
    expect([light(sun).shown, light(sun).seen, light(hemi).shown, light(hemi).seen]).toEqual([true, true, true, true]); // the frame's lights
    expect(light(core).shown).toBe(false); // a light hidden with its pool stays out: the lights' count, and every program's key, stay
    expect(light(sun).shadowMask).toBe(1 | (1 << WARM_LAYER)); // the casters are tested against the frame camera's own layers
  });

  test('everything is put back exactly, a mesh hidden by an ancestor too, and the render target in use', () => {
    const { scene, camera, figure, pool } = smallScene();
    const { renderer } = stub();
    const before = flags(scene);
    const mine = new THREE.WebGLRenderTarget(4, 4);
    renderer.setRenderTarget(mine);
    const cameraMask = camera.layers.mask;
    new ShadowWarm().warm(renderer, scene, camera);
    expect(flags(scene)).toEqual(before);
    expect([pool.visible, figure.visible, shown(figure)]).toEqual([false, true, false]);
    expect(camera.layers.mask).toBe(cameraMask);
    expect(renderer.getRenderTarget()).toBe(mine);
  });

  test('a draw that throws still puts everything back', () => {
    const { scene, camera } = smallScene();
    const { renderer, failNext } = stub();
    const before = flags(scene);
    failNext();
    expect(() => new ShadowWarm().warm(renderer, scene, camera)).toThrow('the draw failed');
    expect(flags(scene)).toEqual(before);
    expect(renderer.getRenderTarget()).toBeNull();
  });

  test("an instanced caster with none to draw casts one instance in the warm draw, given at its draw after its own hook (the Husk herd counts its figures within the render; the lock slabs and the near detail stand at none), so its depth pipeline is built here, not at its first in play; one with no room for an instance stays at none; counts and hooks put back", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const herd = new HuskHerd(4, () => []);
    const box = new THREE.BoxGeometry(), stone = new THREE.MeshStandardMaterial();
    const slabs = new THREE.InstancedMesh(box, stone, 6);
    slabs.name = 'slabs';
    slabs.count = 0;
    slabs.castShadow = true;
    const roomless = new THREE.InstancedMesh(box, stone, 0);
    roomless.name = 'roomless';
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    scene.add(herd.root, slabs, roomless, sun, sun.target, camera);
    const meshes = herd.root.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    const casters = [...meshes, slabs, roomless];
    const held = () => casters.map((m) => [m.name, m.count, m.onBeforeShadow]);
    const before = held(), was = flags(scene);
    const { renderer, drawn } = stub();
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
    const at = (o: THREE.Object3D) => drawn[0].meshes.find((x) => x.o === o)!;
    for (const m of [...meshes.filter((x) => x.castShadow), slabs]) expect([m.name, at(m).casts, at(m).count]).toEqual([m.name, true, 1]);
    // The herd's core and halo never cast: no depth program for them, and they stay at none (jtidy item 9).
    expect(meshes.filter((x) => !x.castShadow).map((m) => [m.name, at(m).casts, at(m).count])).toEqual([['husks:core', false, 0], ['husks:halo', false, 0]]);
    expect(at(roomless).count).toBe(0); // never drawn over an empty instance buffer
    expect([held(), flags(scene)]).toEqual([before, was]);
    expect(herd.count).toBe(0);
  });

  test('no warm draw while the shadows are off', () => {
    const { scene, camera } = smallScene();
    const { renderer, drawn, shadowMap } = stub(false);
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(false);
    expect(drawn).toHaveLength(0);
    expect(shadowMap.needsUpdate).toBe(false);
  });

  test('R3-20: a later warm draw draws only what is new since: a mesh not yet warmed, or warmed with another material', () => {
    const { scene, camera, wall, page, pool } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new ShadowWarm();
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    expect(warm.warm(renderer, scene, camera)).toBe(false); // nothing new: no draw at all
    expect(drawn).toHaveLength(1);
    const kit = new THREE.Group(); // the people's figures, arriving mid-run in a hidden group
    kit.visible = false;
    const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    body.name = 'body';
    body.castShadow = true;
    kit.add(body);
    pool.add(kit);
    const before = flags(scene);
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    const late = drawn[1];
    const at = (o: THREE.Object3D) => late.meshes.find((m) => m.o === o)!;
    expect([at(body).shown, at(body).casts, at(body).culled]).toEqual([true, true, false]); // the new one, cast and unculled
    expect([at(page).shown, at(wall).culled]).toEqual([false, true]); // the warmed ones as they are (the wall casting, as it does)
    expect(flags(scene)).toEqual(before);
    wall.material = new THREE.MeshStandardMaterial({ alphaTest: 0.5 }); // another material: another depth variant
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    expect([drawn[2].meshes.find((m) => m.o === wall)!.culled, drawn[2].meshes.find((m) => m.o === body)!.culled]).toEqual([false, true]); // the wall new again, the body as it is
    warm.drop(); // a restored context: every program went with the lost one
    expect(warm.warm(renderer, scene, camera)).toBe(true);
    expect(drawn[3].meshes.every((m) => m.shown && m.casts && !m.culled)).toBe(true);
  });

  test("depthKind: what a mesh's depth program depends on (three's getDepthMaterial and the program's key), and nothing else", () => {
    const box = new THREE.BoxGeometry(), tex = new THREE.Texture();
    const plain = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
    const kind = depthKind(plain);
    expect(depthKind(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ color: 0xff0000, map: tex })))).toBe(kind); // a map without a cut-out
    expect(depthKind(new THREE.Mesh(box, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5 })))).not.toBe(kind); // a cut-out
    expect(depthKind(new THREE.Mesh(box, new THREE.MeshStandardMaterial({ alphaToCoverage: true })))).not.toBe(kind);
    expect(depthKind(new THREE.Mesh(box, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })))).not.toBe(kind);
    expect(depthKind(new THREE.Mesh(box, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.FrontSide })))).not.toBe(kind);
    expect(depthKind(new THREE.InstancedMesh(box, plain.material, 2))).not.toBe(kind);
    expect(depthKind(new THREE.SkinnedMesh(box, plain.material))).not.toBe(kind);
    const own = new THREE.Mesh(box, plain.material);
    own.customDepthMaterial = new THREE.MeshDepthMaterial();
    expect(depthKind(own)).not.toBe(kind);
  });

  test('a warm draw of one kind: only the new meshes of that kind cast in it, those of other kinds cast nothing and are left new; kinds lists what is left, in the scene\'s order', () => {
    const { scene, camera, wall, page, figure, crowd } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new ShadowWarm();
    const before = flags(scene);
    const kinds = warm.kinds(renderer, scene);
    expect(kinds).toEqual([depthKind(wall), depthKind(figure), depthKind(crowd)]); // the wall and the page are one kind
    expect(warm.warm(renderer, scene, camera, kinds[1])).toBe(true);
    /** The meshes a draw drew as new: shown, casting and unculled (a warmed one casts as it does, culled as ever). */
    const casts = (d: (typeof drawn)[number]): string[] => d.meshes.filter((m) => m.shown && m.casts && !m.culled).map((m) => m.o.name);
    expect(casts(drawn[0])).toEqual(['figure']);
    expect(drawn[0].meshes.find((m) => m.o === figure)!.shown).toBe(true); // shown, as ever, though its pool is hidden
    expect(flags(scene)).toEqual(before); // the crowd casting again, as it does
    expect(warm.kinds(renderer, scene)).toEqual([kinds[0], kinds[2]]);
    expect(warm.warm(renderer, scene, camera, kinds[2])).toBe(true);
    expect(casts(drawn[1])).toEqual(['crowd']);
    expect(warm.warm(renderer, scene, camera)).toBe(true); // the rest, all of it
    expect(casts(drawn[2])).toEqual(['wall', 'page']);
    expect(warm.kinds(renderer, scene)).toEqual([]);
    expect(warm.warm(renderer, scene, camera, kinds[0])).toBe(false); // nothing new
    expect(new ShadowWarm().kinds(stub(false).renderer, scene)).toEqual([]); // the shadows off: no warm draw to come
    expect([page.visible, flags(scene)]).toEqual([false, before]);
  });

  test('a draw that throws warms nothing: the next draws it all again', () => {
    const { scene, camera } = smallScene();
    const { renderer, drawn, failNext } = stub();
    const warm = new ShadowWarm();
    failNext();
    expect(() => warm.warm(renderer, scene, camera)).toThrow();
    const ok = stub();
    expect(warm.warm(ok.renderer, scene, camera)).toBe(true);
    expect(ok.drawn[0].meshes.every((m) => m.casts)).toBe(true);
    expect(drawn).toHaveLength(1);
  });

  test('R3-20: the story\'s hidden things are left exactly as they were: beyond, the shaft, the story props in every trap state, the Husk pool and the veil', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    scene.add(camera);
    const world = createWorld(7);
    const beyond = createBeyond(world.exit);
    beyond.group.visible = false; // as before the ending
    const shaft = createShaft();
    shaft.group.visible = false; // as after the opening
    scene.add(beyond.group, shaft.group);
    const props = new StoryPropsView(scene);
    const at = cellCenter(cellIdx(MID, MID - 12));
    const prop = (id: PropView['id'], state: string, key: string, dx: number): PropView => ({ id, state, key, x: at.x + dx, z: at.z, yaw: 0 });
    props.apply([
      prop('trap', 'set', 'trap-set', 0), prop('trap', 'lit', 'trap-lit', 4), prop('trap', 'burnt', 'trap-burnt', 8),
      prop('stone', 'down', 'stone', 12), prop('slab', 'shut', 'slab', 16), prop('core', 'loose', 'core', 20),
      prop('socket', 'empty', 'socket', 24), prop('timber', 'wedged', 'timber', 28),
    ]);
    props.apply([]); // every story prop hidden, each look built once
    const pool = new HuskPool(scene, 4); // idle: every figure hidden, its lights dark
    const veil = buildHideVeil(makeTextures());
    camera.add(veil); // hidden until a hide
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    scene.add(sun, sun.target, new THREE.HemisphereLight());
    const before = flags(scene);
    const { renderer, drawn } = stub();
    new ShadowWarm().warm(renderer, scene, camera);
    // Each caster was drawn casting, shown and unculled; each that casts nothing was left as it is (jtidy item 9).
    expect(drawn[0].meshes.every((m) => (m.o.castShadow ? m.shown && m.casts && !m.culled : !m.casts))).toBe(true);
    expect(drawn[0].meshes.filter((m) => m.casts).length).toBeGreaterThanOrEqual(10);
    expect(flags(scene)).toEqual(before); // and are all exactly as they were
    expect(pool.size).toBe(4);
  });
});
