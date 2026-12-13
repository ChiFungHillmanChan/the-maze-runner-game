import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { MainWarm, mainKind } from '../../../src/render/gfx/mainWarm';
import { WARM_LAYER, lightsState } from '../../../src/render/gfx/shadowWarm';
import { HuskHerd } from '../../../src/render/husk/herd';
import { threeOnFakeGl } from '../fakeThree';

/** Whether `o` and every ancestor of it are shown. */
const shown = (o: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
  return true;
};

/** Every object's flags the warm draw may touch, its layers, and what a draw's count reads, in traversal order. */
function flags(root: THREE.Object3D) {
  const out: unknown[] = [];
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as (THREE.BufferGeometry & Partial<THREE.InstancedBufferGeometry>) | undefined;
    out.push({
      name: o.name || o.type, visible: o.visible, frustumCulled: o.frustumCulled, mask: o.layers.mask, hook: o.onBeforeRender,
      count: (o as Partial<THREE.InstancedMesh>).count, range: g ? [g.drawRange.start, g.drawRange.count] : null, instances: g?.instanceCount,
    });
  });
  return out;
}

/**
 * A renderer stub: the render target in use, the scissor, the shadow map's switches, the frame count, and each render's
 * view of the scene as it was drawn (after each mesh's onBeforeRender, as three calls it before a draw).
 */
function stub() {
  let target: THREE.WebGLRenderTarget | null = null;
  let scissorTest = false;
  const scissor = new THREE.Vector4(0, 0, 300, 150);
  const shadowMap = { enabled: true, autoUpdate: true, needsUpdate: false };
  const info = { render: { frame: 0 } };
  const calls: string[] = [];
  type Seen = { o: THREE.Object3D; shown: boolean; culled: boolean; seen: boolean; count?: number; range: number; instances?: number };
  const drawn: { target: THREE.WebGLRenderTarget | null; scissor: number[] | null; cameraMask: number; auto: boolean; due: boolean; meshes: Seen[]; lights: { o: THREE.Light; shown: boolean; seen: boolean }[] }[] = [];
  let fail = false;
  const renderer = {
    shadowMap, info,
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    getScissorTest: () => scissorTest,
    setScissorTest: (on: boolean) => { scissorTest = on; },
    getScissor: (v: THREE.Vector4) => v.copy(scissor),
    setScissor: (x: number | THREE.Vector4, y?: number, w?: number, h?: number) => {
      if (typeof x === 'number') scissor.set(x, y!, w!, h!);
      else scissor.copy(x);
    },
    getContext: () => ({ getError: () => { calls.push(`getError after ${drawn.length}`); return 0; } }),
    render(scene: THREE.Scene, camera: THREE.Camera) {
      info.render.frame++;
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld(); // as three's render begins: the Husk herd counts its figures here
      const meshes: Seen[] = [];
      const lights: (typeof drawn)[number]['lights'] = [];
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints) {
          const seen = o.layers.test(camera.layers);
          if (seen && shown(o)) o.onBeforeRender(renderer as never, scene, camera, m.geometry, m.material as THREE.Material, null as never);
          const g = m.geometry as THREE.BufferGeometry & Partial<THREE.InstancedBufferGeometry>;
          meshes.push({ o, shown: shown(o), culled: o.frustumCulled, seen, count: (o as Partial<THREE.InstancedMesh>).count, range: g.drawRange.count, instances: g.instanceCount });
        } else if ((o as THREE.Light).isLight) lights.push({ o: o as THREE.Light, shown: shown(o), seen: o.layers.test(camera.layers) });
      });
      drawn.push({ target, scissor: scissorTest ? scissor.toArray() : null, cameraMask: camera.layers.mask, auto: shadowMap.autoUpdate, due: shadowMap.needsUpdate, meshes, lights });
      if (fail) { fail = false; throw new Error('the draw failed'); }
    },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, drawn, calls, shadowMap, info, failNext: () => { fail = true; }, scissor: () => [scissorTest, scissor.toArray()] };
}

/** The yard in small: two walls of one kind, a hidden page, a hidden pool with a skinned figure and a light, an empty crowd, grass, a sprite. */
function smallScene() {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry(), stone = new THREE.MeshStandardMaterial();
  const wall = new THREE.Mesh(box, stone);
  wall.name = 'wall';
  const wall2 = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), stone); // another geometry, its layout the same
  wall2.name = 'wall2';
  const page = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  page.name = 'page';
  page.visible = false;
  const pool = new THREE.Group();
  pool.name = 'pool';
  pool.visible = false;
  const figure = new THREE.SkinnedMesh(box, new THREE.MeshPhysicalMaterial());
  figure.name = 'figure';
  const core = new THREE.PointLight(0xff0000, 1);
  core.name = 'core';
  pool.add(figure, core);
  const crowd = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial(), 8);
  crowd.name = 'crowd';
  crowd.count = 0; // none standing yet
  const blades = new THREE.InstancedBufferGeometry();
  blades.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  blades.instanceCount = 100;
  const grass = new THREE.Mesh(blades, new THREE.MeshStandardMaterial());
  grass.name = 'grass';
  grass.onBeforeRender = () => { blades.instanceCount = 0; }; // the eye out of its reach
  const empty = new THREE.BufferGeometry().copy(box);
  empty.setDrawRange(0, 0);
  const course = new THREE.Mesh(empty, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  course.name = 'course';
  const spark = new THREE.Sprite(new THREE.SpriteMaterial());
  spark.name = 'spark';
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.name = 'sun';
  sun.castShadow = true;
  const camera = new THREE.PerspectiveCamera();
  scene.add(wall, wall2, page, pool, crowd, grass, course, spark, sun, sun.target, camera);
  return { scene, camera, wall, wall2, page, pool, figure, core, crowd, grass, blades, course, spark, sun };
}

/** smallScene at night: the base's 3 point lights and the 6 Husk pools' (9 shown, none casting), beside the sun. */
function nightScene() {
  const s = smallScene();
  const points = Array.from({ length: 9 }, (_, i) => {
    const p = new THREE.PointLight(0xffaa66, 4, 12);
    p.name = i < 3 ? `fire${i}` : `husk${i - 3}`;
    s.scene.add(p);
    return p;
  });
  return { ...s, points };
}

/** The scene target of the passes route: half-float, multisampled, with a depth texture. */
const sceneTarget = (): THREE.WebGLRenderTarget =>
  new THREE.WebGLRenderTarget(1920, 1080, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(1920, 1080), colorSpace: THREE.NoColorSpace });

describe("the main pass's warm draw (jank-yard)", () => {
  test("mainKind: what a draw's program and pipeline depend on: its type, instancing, skinning, its materials and its geometry's layout; never where it stands or its geometry's values", () => {
    const box = new THREE.BoxGeometry(), mat = new THREE.MeshStandardMaterial();
    const kind = mainKind(new THREE.Mesh(box, mat));
    const moved = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 1), mat);
    moved.position.set(5, 0, 2);
    moved.name = 'another';
    expect(mainKind(moved)).toBe(kind);
    expect(mainKind(new THREE.Mesh(box, new THREE.MeshStandardMaterial()))).not.toBe(kind); // another material: maybe another program
    expect(mainKind(new THREE.InstancedMesh(box, mat, 2))).not.toBe(kind);
    const coloured = new THREE.InstancedMesh(box, mat, 2);
    coloured.setColorAt(0, new THREE.Color());
    expect(mainKind(coloured)).not.toBe(mainKind(new THREE.InstancedMesh(box, mat, 2)));
    expect(mainKind(new THREE.SkinnedMesh(box, mat))).not.toBe(kind);
    const tinted = box.clone();
    tinted.setAttribute('color', new THREE.BufferAttribute(new Float32Array(box.attributes.position.count * 3), 3));
    expect(mainKind(new THREE.Mesh(tinted, mat))).not.toBe(kind); // another attribute: another vertex layout
    const halfUv = box.clone();
    halfUv.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(box.attributes.uv.count * 2), 2, true));
    expect(mainKind(new THREE.Mesh(halfUv, mat))).not.toBe(kind); // another format
    const morphed = box.clone();
    morphed.morphAttributes.position = [box.attributes.position.clone()];
    expect(mainKind(new THREE.Mesh(morphed, mat))).not.toBe(kind);
    expect(mainKind(new THREE.Mesh(box, [mat, mat]))).not.toBe(kind);
    const sprite = new THREE.SpriteMaterial();
    expect(mainKind(new THREE.Sprite(sprite))).not.toBe(mainKind(new THREE.Mesh(new THREE.Sprite(sprite).geometry, sprite)));
    expect(mainKind(new THREE.Points(box, mat))).not.toBe(kind);
    expect(mainKind(new THREE.LineSegments(box, mat))).not.toBe(mainKind(new THREE.Line(box, mat)));
  });

  test('kinds: each new kind once, in the scene\'s order, hidden ones too', () => {
    const { scene, camera, wall, page, figure, crowd, grass, course, spark } = smallScene();
    expect(new MainWarm().kinds(stub().renderer, scene, camera, null)).toEqual([wall, page, figure, crowd, grass, course, spark].map(mainKind)); // the two walls are one kind
  });

  test('one draw into a 1 x 1 twin of the scene target: one of each kind, shown, unculled and on the layer the camera alone sees; the lights the frame\'s, the shadow pass not run; a round trip after', () => {
    const { scene, camera, wall, wall2, page, figure, core, sun, crowd, grass, course, spark } = smallScene();
    const { renderer, drawn, calls } = stub();
    const of = sceneTarget();
    expect(new MainWarm().warm(renderer, scene, camera, of)).toBe(true);
    expect(drawn).toHaveLength(1);
    const [d] = drawn;
    const t = d.target!;
    expect(t).not.toBe(of);
    expect([t.width, t.height, t.texture.type, t.samples, t.depthBuffer, t.texture.colorSpace, t.depthTexture?.type]).toEqual([1, 1, THREE.HalfFloatType, 4, true, THREE.NoColorSpace, of.depthTexture!.type]);
    expect(d.scissor).toBeNull();
    expect(d.cameraMask).toBe(1 << WARM_LAYER);
    const at = (o: THREE.Object3D) => d.meshes.find((m) => m.o === o)!;
    for (const o of [wall, page, figure, crowd, grass, course, spark]) expect([o.name, at(o).shown, at(o).culled, at(o).seen]).toEqual([o.name, true, false, true]);
    expect(at(wall2).seen).toBe(false); // the walls' kind is drawn once
    expect(at(crowd).count).toBeGreaterThan(0); // three draws no instanced mesh of none
    expect(at(grass).instances).toBeGreaterThan(0); // nor a geometry of no instances, its own hook run first
    expect(at(course).range).toBeGreaterThan(0); // nor an empty draw range
    expect([d.auto, d.due]).toEqual([false, false]); // the shadow pass is the shadow warm's (gfx/shadowWarm)
    const light = (l: THREE.Light) => d.lights.find((x) => x.o === l)!;
    expect([light(sun).shown, light(sun).seen]).toEqual([true, true]);
    expect(light(core).shown).toBe(false); // a light hidden stays out: the lights' count, and every program's key, stay
    expect(calls).toEqual(['getError after 1']);
  });

  test('on the direct route: the canvas itself, scissored to one pixel, the scissor put back', () => {
    const { scene, camera } = smallScene();
    const { renderer, drawn, scissor } = stub();
    const before = scissor();
    new MainWarm().warm(renderer, scene, camera, null);
    expect(drawn[0].target).toBeNull();
    expect(drawn[0].scissor).toEqual([0, 0, 1, 1]);
    expect(scissor()).toEqual(before);
  });

  test('everything is put back exactly: flags, layers, counts, ranges, hooks, the shadow map, the render target, the camera; a draw counts a frame, as any render', () => {
    const { scene, camera } = smallScene();
    const { renderer, shadowMap, info } = stub();
    const mine = sceneTarget();
    renderer.setRenderTarget(mine);
    shadowMap.needsUpdate = true;
    const before = flags(scene), cameraMask = camera.layers.mask;
    new MainWarm().warm(renderer, scene, camera, mine);
    expect(flags(scene)).toEqual(before);
    expect([camera.layers.mask, renderer.getRenderTarget(), shadowMap.autoUpdate, shadowMap.needsUpdate]).toEqual([cameraMask, mine, true, true]);
    expect(info.render.frame).toBe(1); // never set back: three updates a geometry, a skeleton, once a frame number
  });

  test('a draw that throws puts everything back and warms nothing: the next draws it all again', () => {
    const { scene, camera, wall } = smallScene();
    const { renderer, drawn, failNext, scissor } = stub();
    const before = flags(scene), sc = scissor();
    const warm = new MainWarm();
    failNext();
    expect(() => warm.warm(renderer, scene, camera, null)).toThrow('the draw failed');
    expect([flags(scene), scissor(), renderer.getRenderTarget()]).toEqual([before, sc, null]);
    expect(warm.warm(renderer, scene, camera, null)).toBe(true);
    expect(drawn[1].meshes.find((m) => m.o === wall)!.seen).toBe(true);
  });

  test('a warm of one kind (a stage of the warm in play, gfx/finish) draws that kind alone, one draw of it, and marks every draw of it, none other: kinds then lists the rest, and the same kind again draws nothing (jtidy)', () => {
    const { scene, camera, wall, wall2, page, figure, crowd, grass, course, spark } = smallScene();
    const { renderer, drawn, calls } = stub();
    const warm = new MainWarm(), of = sceneTarget();
    const all = warm.kinds(renderer, scene, camera, of);
    expect(warm.warm(renderer, scene, camera, of, mainKind(figure))).toBe(true);
    const seen = (i: number): THREE.Object3D[] => drawn[i].meshes.filter((m) => m.seen).map((m) => m.o);
    expect(seen(0)).toEqual([figure]);
    expect(drawn[0].meshes.find((m) => m.o === page)!.shown).toBe(false); // what is not drawn is not shown either
    expect(calls).toEqual(['getError after 1']);
    expect(warm.kinds(renderer, scene, camera, of)).toEqual(all.filter((k) => k !== mainKind(figure)));
    expect(warm.warm(renderer, scene, camera, of, mainKind(figure))).toBe(false);
    expect(warm.warm(renderer, scene, camera, of, 'no such kind')).toBe(false);
    expect(drawn).toHaveLength(1);
    expect(warm.warm(renderer, scene, camera, of, mainKind(wall))).toBe(true);
    expect(seen(1)).toEqual([wall]); // the walls' kind, one draw of it
    expect(warm.kinds(renderer, scene, camera, of)).toEqual([page, crowd, grass, course, spark].map(mainKind)); // wall2, of its kind, is marked too
    expect(warm.warm(renderer, scene, camera, of)).toBe(true); // the rest, all at once, as the build's
    expect(seen(2)).toEqual([page, crowd, grass, course, spark]);
    expect(wall2.name).toBe('wall2');
  });

  test("in play, intermediate draws can share the last draw's GPU round trip without repeating a kind", () => {
    const { scene, camera } = smallScene();
    const { renderer, drawn, calls } = stub();
    const warm = new MainWarm();
    const kinds = warm.kinds(renderer, scene, camera, null);
    for (const kind of kinds.slice(0, -1)) {
      expect(warm.warm(renderer, scene, camera, null, kind, false, false)).toBe(true);
    }
    expect(calls).toEqual([]);
    expect(warm.kinds(renderer, scene, camera, null)).toEqual(kinds.slice(-1));
    expect(warm.warm(renderer, scene, camera, null, kinds.at(-1))).toBe(true);
    warm.waitForDraws(renderer); // nothing left to wait for
    expect(drawn).toHaveLength(kinds.length);
    expect(calls).toEqual([`getError after ${kinds.length}`]);
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([]);
  });

  test('a cancelled batch can wait without another draw, and a lost context discards the wait', () => {
    const { scene, camera, wall, figure } = smallScene();
    const { renderer, calls } = stub();
    const warm = new MainWarm();
    warm.warm(renderer, scene, camera, null, mainKind(wall), false, false);
    warm.waitForDraws(renderer);
    expect(calls).toEqual(['getError after 1']);
    warm.warm(renderer, scene, camera, null, mainKind(figure), false, false);
    warm.drop();
    warm.waitForDraws(renderer);
    expect(calls).toEqual(['getError after 1']);
  });

  test('idempotent: a second warm draws nothing; a mesh added since, or given another material, is drawn alone; drop makes all new again', () => {
    const { scene, camera, wall, wall2 } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm(), of = sceneTarget();
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    expect(warm.warm(renderer, scene, camera, of)).toBe(false);
    expect(warm.kinds(renderer, scene, camera, of)).toEqual([]);
    expect(drawn).toHaveLength(1);
    const kit = new THREE.Group(); // the people's figures, arriving in a hidden group
    kit.visible = false;
    const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial());
    kit.add(body);
    scene.add(kit);
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    const seen = (i: number): THREE.Object3D[] => drawn[i].meshes.filter((m) => m.seen).map((m) => m.o);
    expect(seen(1)).toEqual([body]);
    wall2.material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    expect(seen(2)).toEqual([wall2]);
    warm.drop(); // a restored context: every program went with the lost one
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    expect(seen(3)).toContain(wall);
  });

  test('the twin is keyed on the scene target\'s whole kind (targetKind): a target of another format, more attachments, a stencil or another depth format gets a twin of its own, of its kind', () => {
    const { scene, camera, wall } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm();
    const opts = { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, colorSpace: THREE.NoColorSpace } as const;
    const targets = [
      new THREE.WebGLRenderTarget(8, 8, { ...opts, depthTexture: new THREE.DepthTexture(8, 8) }),
      new THREE.WebGLRenderTarget(8, 8, { ...opts, format: THREE.RGFormat, depthTexture: new THREE.DepthTexture(8, 8) }),
      new THREE.WebGLRenderTarget(8, 8, { ...opts, count: 2, depthTexture: new THREE.DepthTexture(8, 8) }), // MRT
      new THREE.WebGLRenderTarget(8, 8, {
        ...opts, stencilBuffer: true,
        depthTexture: new THREE.DepthTexture(8, 8, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat),
      }),
    ];
    for (const t of targets) {
      wall.material = new THREE.MeshStandardMaterial(); // something new to draw each time
      expect(warm.warm(renderer, scene, camera, t)).toBe(true);
    }
    const twins = drawn.map((d) => d.target!);
    expect(new Set(twins).size).toBe(targets.length);
    twins.forEach((tw, i) => {
      const t = targets[i];
      expect([tw.width, tw.height]).toEqual([1, 1]);
      expect([tw.texture.format, tw.textures.length, tw.samples, tw.stencilBuffer, tw.depthTexture?.format, tw.depthTexture?.type])
        .toEqual([t.texture.format, t.textures.length, t.samples, t.stencilBuffer, t.depthTexture?.format, t.depthTexture?.type]);
    });
    wall.material = new THREE.MeshStandardMaterial();
    warm.warm(renderer, scene, camera, new THREE.WebGLRenderTarget(16, 16, { ...opts, format: THREE.RGFormat, depthTexture: new THREE.DepthTexture(16, 16) }));
    expect(drawn.at(-1)!.target!.texture.format).toBe(THREE.RGFormat); // one twin is kept: the kind of the last target
  });

  test('an instanced mesh of capacity 0 (trees.ts sizes a shape\'s meshes by its trees, which can be none) is not drawn, its count left at 0, and not marked: another of its kind is drawn for it, and it is drawn once it has room', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const box = new THREE.BoxGeometry(), bark = new THREE.MeshStandardMaterial();
    const none = new THREE.InstancedMesh(box, bark, 0);
    none.name = 'none';
    const some = new THREE.InstancedMesh(box, bark, 3);
    some.name = 'some';
    some.count = 0;
    scene.add(none, some, camera);
    expect(mainKind(none)).toBe(mainKind(some));
    const { renderer, drawn } = stub();
    const warm = new MainWarm(), of = sceneTarget();
    expect(warm.kinds(renderer, scene, camera, of)).toEqual([mainKind(some)]);
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    const at = (i: number, o: THREE.Object3D) => drawn[i].meshes.find((m) => m.o === o)!;
    expect([at(0, none).seen, at(0, none).count]).toEqual([false, 0]); // never drawn over an empty instance buffer
    expect([at(0, some).seen, at(0, some).count]).toEqual([true, 1]); // the kind's draw: one with room for an instance
    expect(none.count).toBe(0);
    expect(warm.warm(renderer, scene, camera, of)).toBe(false); // nothing new that can draw
    // Not marked: given room (a new instance buffer), it is new, and drawn.
    none.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(2 * 16), 16);
    none.count = 0;
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    expect([at(1, none).seen, at(1, none).count]).toEqual([true, 1]);
  });

  test("the Husk herd at none, which counts its figures in its own updateMatrixWorld within the render, is drawn all the same: each of its five meshes with one instance, given at the draw after the mesh's own hook; its count and hooks put back", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const herd = new HuskHerd(4, () => []); // day 1's afternoon: no Husk out
    scene.add(herd.root, camera);
    const meshes = herd.root.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    expect(meshes.map((m) => [m.name, m.count])).toEqual(['stone', 'root', 'core', 'halo', 'rag'].map((p) => [`${herd.root.name}:${p}`, 0]));
    const { renderer, drawn } = stub();
    const before = flags(scene);
    expect(new MainWarm().warm(renderer, scene, camera, sceneTarget())).toBe(true);
    for (const m of meshes) {
      const seen = drawn[0].meshes.find((x) => x.o === m)!;
      expect([m.name, seen.seen, seen.count]).toEqual([m.name, true, 1]); // its main-pass pipeline is built here, not at the first Husk
    }
    expect(flags(scene)).toEqual(before);
    expect(herd.count).toBe(0);
  });

  test("the record is per target kind (switchfix Fix 1): a draw warmed into a 1-sample target is new for a 4-sample one and for the canvas; a kind warmed into the 4-sample target draws into a 4-sample twin and leaves the others new for it; drop makes all new for every kind", () => {
    const { scene, camera, wall, figure } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm();
    const four = sceneTarget();
    const one = new THREE.WebGLRenderTarget(1920, 1080, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, depthTexture: new THREE.DepthTexture(1920, 1080), colorSpace: THREE.NoColorSpace });
    const all = warm.kinds(renderer, scene, camera, one);
    expect(warm.warm(renderer, scene, camera, one)).toBe(true); // Medium's build: every kind into a 1-sample twin
    expect(drawn[0].target!.samples).toBe(0);
    expect(warm.kinds(renderer, scene, camera, one)).toEqual([]);
    expect(warm.kinds(renderer, scene, camera, four)).toEqual(all); // High's target: another pipeline for every one of them
    expect(warm.kinds(renderer, scene, camera, null)).toEqual(all); // and the canvas (the direct route)
    expect(warm.warm(renderer, scene, camera, four, mainKind(figure))).toBe(true);
    expect(drawn[1].target!.samples).toBe(4);
    expect(drawn[1].meshes.filter((m) => m.seen).map((m) => m.o)).toEqual([figure]);
    expect(warm.kinds(renderer, scene, camera, four)).toEqual(all.filter((k) => k !== mainKind(figure)));
    expect(warm.kinds(renderer, scene, camera, null)).toEqual(all); // the canvas's record is its own
    expect(warm.warm(renderer, scene, camera, four)).toBe(true); // the rest
    expect([warm.kinds(renderer, scene, camera, one), warm.kinds(renderer, scene, camera, four)]).toEqual([[], []]);
    expect(warm.warm(renderer, scene, camera, one)).toBe(false); // back to Medium: its pipelines stand, nothing twice
    expect(warm.warm(renderer, scene, camera, new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(8, 8), colorSpace: THREE.NoColorSpace }))).toBe(false); // another target of a kind warmed
    warm.drop(); // a restored context: every program and pipeline went with the lost one
    expect([warm.kinds(renderer, scene, camera, one), warm.kinds(renderer, scene, camera, four), warm.kinds(renderer, scene, camera, null)]).toEqual([all, all, all]);
    expect(wall.name).toBe('wall');
  });

  test('the twin is made again only when the scene target\'s kind changes, or after a restored context (drop); free disposes it', () => {
    const { scene, camera } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm();
    const late = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    warm.warm(renderer, scene, camera, sceneTarget());
    scene.add(late);
    warm.warm(renderer, scene, camera, sceneTarget()); // another target of the same kind
    expect(drawn[1].target).toBe(drawn[0].target);
    warm.drop(); // a restored context: the twin's GL objects went with the lost one, so it is dropped, not disposed
    let lost = false;
    drawn[0].target!.addEventListener('dispose', () => { lost = true; });
    warm.warm(renderer, scene, camera, sceneTarget());
    expect([drawn[2].target === drawn[0].target, lost]).toEqual([false, false]);
    late.material = new THREE.MeshBasicMaterial();
    const fewer = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, depthTexture: new THREE.DepthTexture(8, 8) });
    warm.warm(renderer, scene, camera, fewer);
    expect(drawn[3].target).not.toBe(drawn[2].target);
    expect(drawn[3].target!.samples).toBe(0);
    let disposed = false;
    drawn[3].target!.addEventListener('dispose', () => { disposed = true; });
    warm.free();
    expect(disposed).toBe(true);
  });
});

describe('the record is per lights state too (lightkey)', () => {
  /** How a point light can leave the frame's lights: three's projectObject takes it only when shown, on a layer the camera sees. */
  const leaves: [string, (l: THREE.PointLight) => void][] = [
    ['removed', (l) => void l.removeFromParent()],
    ['hidden', (l) => void (l.visible = false)],
    ['put in a hidden group', (l) => {
      const g = new THREE.Group();
      g.visible = false;
      l.parent!.add(g);
      g.add(l);
    }],
    ['put on a layer the camera does not see', (l) => void l.layers.set(2)],
  ];

  test.each(leaves)('every kind warmed with 9 point lights shown is drawn again once one is %s, lit or not (the counts are in every program\'s key but a raw shader\'s), each kind once and with the frame\'s lights; not again on a second warm with the same lights; nothing again back at 9', (_, leave) => {
    const s = nightScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm(), of = sceneTarget();
    expect(warm.warm(renderer, s.scene, s.camera, of)).toBe(true); // the build's, with 9
    const one = s.points[8], parent = one.parent!;
    leave(one);
    expect(warm.warm(renderer, s.scene, s.camera, of)).toBe(true); // 8: every program's key is new
    expect(drawn).toHaveLength(2);
    expect(drawn[1].meshes.filter((m) => m.seen).map((m) => m.o)).toEqual([s.wall, s.page, s.figure, s.crowd, s.grass, s.course, s.spark]); // the unlit page, course and spark too
    expect(drawn[1].lights.filter((l) => l.shown && l.seen).map((l) => l.o)).toEqual([s.sun, ...s.points.slice(0, 8)]); // the frame's: the ninth not lit here either
    expect(warm.warm(renderer, s.scene, s.camera, of)).toBe(false); // the same lights: nothing twice
    expect(warm.kinds(renderer, s.scene, s.camera, of)).toEqual([]);
    parent.add(one); // back to 9
    one.visible = true;
    one.layers.set(0);
    expect(warm.kinds(renderer, s.scene, s.camera, of)).toEqual([]);
    expect(warm.warm(renderer, s.scene, s.camera, of)).toBe(false); // a program once linked stays on its material
    expect(drawn).toHaveLength(2);
  });

  test('a change that leaves the lights state as it is warms nothing: a light\'s colour, intensity, distance, decay or place, an ambient light, a hidden light casting', () => {
    const s = nightScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm(), of = sceneTarget();
    expect(warm.warm(renderer, s.scene, s.camera, of)).toBe(true);
    s.points[0].color.set(0x33ff66);
    s.points[1].intensity = 40;
    s.points[2].distance = 3;
    s.points[3].decay = 1;
    s.points[4].position.set(9, 2, -4);
    s.sun.intensity = 0.5;
    s.scene.add(new THREE.AmbientLight(0xffffff, 2)); // a colour, summed: no count
    s.core.castShadow = true; // in the hidden pool: not the frame's
    expect(warm.kinds(renderer, s.scene, s.camera, of)).toEqual([]);
    expect(warm.warm(renderer, s.scene, s.camera, of)).toBe(false);
    expect(drawn).toHaveLength(1);
  });

  test("which draws a lights change makes new: every one but a raw shader material's (getProgramCacheKey keys the counts in `if ( parameters.isRawShaderMaterial === false )`), lit (Lambert, Toon, Phong, Standard, Physical, Shadow, a ShaderMaterial with lights on) or not (Basic, a ShaderMaterial without, points, a line, a sprite), and a mesh with one raw material among others; never a raw shader material, nor a mesh whose materials are all raw", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const box = new THREE.BoxGeometry();
    const mesh = (m: THREE.Material | THREE.Material[], name: string): THREE.Mesh => Object.assign(new THREE.Mesh(box, m), { name });
    const raw = (): THREE.RawShaderMaterial => new THREE.RawShaderMaterial({ vertexShader: 'void main() {}', fragmentShader: 'void main() {}' });
    const keyed = [
      mesh(new THREE.MeshLambertMaterial(), 'lambert'), mesh(new THREE.MeshToonMaterial(), 'toon'), mesh(new THREE.MeshPhongMaterial(), 'phong'),
      mesh(new THREE.MeshStandardMaterial(), 'standard'), mesh(new THREE.MeshPhysicalMaterial(), 'physical'), mesh(new THREE.ShadowMaterial(), 'shadow'),
      mesh(new THREE.ShaderMaterial({ lights: true, uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.lights) }), 'shader lit'),
      mesh([new THREE.MeshBasicMaterial(), new THREE.MeshStandardMaterial()], 'groups'),
      mesh(new THREE.MeshBasicMaterial(), 'basic'), mesh(new THREE.ShaderMaterial(), 'shader'),
      Object.assign(new THREE.Points(box, new THREE.PointsMaterial()), { name: 'points' }),
      Object.assign(new THREE.Line(box, new THREE.LineBasicMaterial()), { name: 'line' }),
      Object.assign(new THREE.Sprite(new THREE.SpriteMaterial()), { name: 'sprite' }),
      mesh([raw(), new THREE.MeshBasicMaterial()], 'raw and basic'),
    ];
    const raws = [mesh(raw(), 'raw'), mesh([raw(), raw()], 'raws')];
    const light = new THREE.PointLight();
    scene.add(...keyed, ...raws, light, camera);
    const { renderer } = stub();
    const warm = new MainWarm();
    warm.warm(renderer, scene, camera, null);
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([]);
    light.visible = false;
    expect(warm.kinds(renderer, scene, camera, null)).toEqual(keyed.map(mainKind));
  });

  test('lightsState: what three keys a lit program by, from the frame\'s lights: each type\'s count, each type\'s casters, a spot\'s map, the light probes, and whether the shadow map is on with a caster', () => {
    const s = nightScene();
    const { renderer, shadowMap } = stub();
    const state = (): string => lightsState(renderer, s.scene, s.camera);
    const nine = state();
    const spot = new THREE.SpotLight(), mapped = new THREE.SpotLight();
    mapped.map = new THREE.Texture();
    const changes: [string, () => void, () => void][] = [
      ['a point light casting', () => void (s.points[0].castShadow = true), () => void (s.points[0].castShadow = false)],
      ['the sun casting no more (Shadows Off)', () => void (s.sun.castShadow = false), () => void (s.sun.castShadow = true)],
      ['the shadow map off', () => void (shadowMap.enabled = false), () => void (shadowMap.enabled = true)],
      ['the hidden pool shown (its light with it)', () => void (s.pool.visible = true), () => void (s.pool.visible = false)],
      ['a spot light', () => void s.scene.add(spot), () => void spot.removeFromParent()],
      ['a hemisphere light', () => void s.scene.add(new THREE.HemisphereLight()), () => void s.scene.children.at(-1)!.removeFromParent()],
      ['a rect area light', () => void s.scene.add(new THREE.RectAreaLight()), () => void s.scene.children.at(-1)!.removeFromParent()],
      ['a light probe', () => void s.scene.add(new THREE.LightProbe()), () => void s.scene.children.at(-1)!.removeFromParent()],
      ['a second directional light', () => void s.scene.add(new THREE.DirectionalLight()), () => void s.scene.children.at(-1)!.removeFromParent()],
    ];
    for (const [what, change, undo] of changes) {
      change();
      expect(state(), what).not.toBe(nine);
      undo();
      expect(state(), `${what}, undone`).toBe(nine);
    }
    s.scene.add(spot);
    const plainSpot = state();
    spot.removeFromParent();
    s.scene.add(mapped);
    expect(state()).not.toBe(plainSpot); // a spot's map is a count of its own (numSpotLightMaps)
  });

  test('the record is per target kind and lights state at once: a lights change leaves another target\'s record its own; drop clears every one', () => {
    const s = nightScene();
    const { renderer } = stub();
    const warm = new MainWarm(), four = sceneTarget();
    const one = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, depthTexture: new THREE.DepthTexture(64, 64), colorSpace: THREE.NoColorSpace });
    const all = warm.kinds(renderer, s.scene, s.camera, one);
    warm.warm(renderer, s.scene, s.camera, one); // Medium's run, 9 lights
    s.points[8].visible = false;
    warm.warm(renderer, s.scene, s.camera, four); // High's, 8 lights
    expect(warm.kinds(renderer, s.scene, s.camera, one)).toEqual(all); // Medium's target under 8: every kind new
    expect(warm.kinds(renderer, s.scene, s.camera, four)).toEqual([]);
    s.points[8].visible = true;
    expect(warm.kinds(renderer, s.scene, s.camera, one)).toEqual([]);
    expect(warm.kinds(renderer, s.scene, s.camera, four)).toEqual(all); // High's target under 9: every kind new
    warm.drop();
    expect([warm.kinds(renderer, s.scene, s.camera, one), warm.kinds(renderer, s.scene, s.camera, four)]).toEqual([all, all]);
  });

  /** A wall (lit) and a page (unlit) under 9 point lights, on three's own renderer on the fake GL. */
  function onThree() {
    const renderer = threeOnFakeGl();
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const page = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    const points = Array.from({ length: 9 }, () => new THREE.PointLight(0xffaa66, 4, 12));
    scene.add(wall, page, ...points, camera);
    return { renderer, scene, camera, wall, page, points, programs: (): number => renderer.info.programs!.length };
  }

  test("the cause, pinned on three's own renderer: a light-count change makes the lit material's program new at the frame's draw, the unlit one's not; back at the count before, three links nothing", () => {
    const { renderer, scene, camera, points, programs } = onThree();
    renderer.render(scene, camera);
    const nine = programs();
    points[8].visible = false;
    renderer.render(scene, camera);
    expect(programs()).toBe(nine + 1); // the wall's, for 8: linked in the frame (on a cold driver, its pipeline too)
    points[8].visible = true;
    renderer.render(scene, camera);
    expect(programs()).toBe(nine + 1);
  });

  test("on three's own renderer: after a light-count change the warm draws the lit kind, so the frame after links no program; back at 9 the warm draws nothing and the frame links nothing", () => {
    const { renderer, scene, camera, points, programs } = onThree();
    const warm = new MainWarm();
    expect(warm.warm(renderer, scene, camera, null)).toBe(true); // the build's
    const built = programs();
    renderer.render(scene, camera);
    expect(programs()).toBe(built); // the warm built the frame's
    points[8].removeFromParent(); // a run with one Husk light fewer
    expect(warm.warm(renderer, scene, camera, null)).toBe(true);
    expect(programs()).toBe(built + 1); // the wall's for 8, in the warm; the page is drawn too, but three looks it up for no count alone
    renderer.render(scene, camera);
    expect(programs()).toBe(built + 1); // the frame links none
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([]);
    scene.add(points[8]);
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([]);
    expect(warm.warm(renderer, scene, camera, null)).toBe(false);
    renderer.render(scene, camera);
    expect(programs()).toBe(built + 1);
  });

  /** The scene target of the passes route, small: what setProgram reads of it is the same at any size. */
  const passesTarget = (): THREE.WebGLRenderTarget =>
    new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, depthTexture: new THREE.DepthTexture(64, 64), colorSpace: THREE.NoColorSpace });

  test("on three's own renderer, review 1's I1 and review 2's I2: a switch between the routes under counts the target was never warmed for links the unlit page's program in the warm, not the frame (three looks it up for the move: getProgramVariant, by the current program's id, colour space and tone mapping); and so does the switch back, though the canvas's record under those counts has the page, drawn with the program it held", () => {
    const { renderer, scene, camera, wall, page, points, programs } = onThree();
    const warm = new MainWarm(), target = passesTarget();
    const frame = (into: THREE.WebGLRenderTarget | null): void => {
      renderer.setRenderTarget(into);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    };
    warm.warm(renderer, scene, camera, target); // a Medium run (the passes), 9
    frame(target);
    warm.warm(renderer, scene, camera, null); // to Low mid-run (direct), 9 still
    frame(null);
    points[8].removeFromParent(); // the next run, on Low: one Husk light fewer
    warm.warm(renderer, scene, camera, null);
    frame(null);
    expect(warm.kinds(renderer, scene, camera, target)).toEqual([wall, page].map(mainKind)); // to Medium mid-run, 8 still
    warm.warm(renderer, scene, camera, target);
    const warmed = programs();
    frame(target);
    expect(programs()).toBe(warmed); // the page's for 8 and the target was linked in the warm
    // Back to Low mid-run, 8 still: at the Low run's warm three drew the page with its program for 9 (it looks an unlit
    // material up for no count alone), so its program for 8 and the canvas was never linked.
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([mainKind(page)]); // it holds another program now
    warm.warm(renderer, scene, camera, null);
    const back = programs();
    frame(null);
    expect(programs()).toBe(back); // linked in the warm
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([]);
    expect(warm.kinds(renderer, scene, camera, target)).toEqual([mainKind(page)]); // drawn here again, it would find its program
    warm.warm(renderer, scene, camera, target);
    frame(target);
    expect(programs()).toBe(back); // and each switch after links nothing
    frame(null);
    frame(target);
    expect(programs()).toBe(back);
  });

  test("on three's own renderer, review 1's second path: one unlit material on a mesh and an instanced mesh (looked up at each draw, for the other kind of object) has both its programs linked for the new counts in the warm, and the frame links none", () => {
    const { renderer, scene, camera, wall, points, programs } = onThree();
    scene.remove(scene.children[1]); // the page
    const basic = new THREE.MeshBasicMaterial(), box = new THREE.BoxGeometry();
    const plain = new THREE.Mesh(box, basic), many = new THREE.InstancedMesh(box, basic, 2);
    scene.add(plain, many);
    const warm = new MainWarm();
    warm.warm(renderer, scene, camera, null);
    renderer.render(scene, camera);
    const built = programs();
    points[8].removeFromParent();
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([wall, plain, many].map(mainKind));
    warm.warm(renderer, scene, camera, null);
    expect(programs()).toBe(built + 3); // the wall's, and the basic material's for each kind of object
    renderer.render(scene, camera);
    expect(programs()).toBe(built + 3);
  });

  test("on three's own renderer: an unlit transparent material shared by two kinds of object (looked up at each draw, for the other kind; drawn far to near, whatever the kind) holds after a frame the program of the kind the frame drew last, not the warm: each was held at the warm, so neither makes its draws new, and no warm draws them again", () => {
    const { renderer, scene, camera, points, programs } = onThree();
    scene.remove(scene.children[1]); // the page
    const mist = new THREE.MeshBasicMaterial({ transparent: true }), box = new THREE.BoxGeometry();
    const far = new THREE.Mesh(box, mist), mid = new THREE.InstancedMesh(box, mist, 2), near = new THREE.Mesh(box, mist);
    far.position.z = -4;
    mid.position.z = -3;
    near.position.z = -2;
    scene.add(far, mid, near); // the warm draws far and mid (each kind's first), last for the instanced; the frame, last for a plain mesh
    const warm = new MainWarm();
    points[8].removeFromParent();
    warm.warm(renderer, scene, camera, null);
    expect([far.onAfterRender, mid.onAfterRender]).toEqual([THREE.Object3D.prototype.onAfterRender, THREE.Object3D.prototype.onAfterRender]); // put back
    const built = programs();
    for (let i = 0; i < 3; i++) {
      renderer.render(scene, camera);
      expect(warm.kinds(renderer, scene, camera, null)).toEqual([]);
    }
    expect(programs()).toBe(built);
  });

  test("on three's own renderer: a raw shader material's program keeps no counts (getProgramCacheKey adds them only `if ( parameters.isRawShaderMaterial === false )`), so its draws are never new for a lights change, and the frame after one links none for it, looked up as it is at each draw", () => {
    const { renderer, scene, camera, wall, points, programs } = onThree();
    scene.remove(scene.children[1]); // the page
    const raw = new THREE.RawShaderMaterial({ vertexShader: 'void main() {}', fragmentShader: 'void main() {}' }), box = new THREE.BoxGeometry();
    scene.add(new THREE.Mesh(box, raw), new THREE.InstancedMesh(box, raw, 2));
    const warm = new MainWarm();
    warm.warm(renderer, scene, camera, null);
    renderer.render(scene, camera);
    const built = programs();
    points[8].removeFromParent();
    expect(warm.kinds(renderer, scene, camera, null)).toEqual([mainKind(wall)]);
    warm.warm(renderer, scene, camera, null);
    expect(programs()).toBe(built + 1); // the wall's
    renderer.render(scene, camera);
    expect(programs()).toBe(built + 1);
  });
});
