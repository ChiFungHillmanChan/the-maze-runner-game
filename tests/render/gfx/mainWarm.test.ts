import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { MainWarm, mainKind } from '../../../src/render/gfx/mainWarm';
import { WARM_LAYER } from '../../../src/render/gfx/shadowWarm';
import { HuskHerd } from '../../../src/render/husk/herd';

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
    const { scene, wall, page, figure, crowd, grass, course, spark } = smallScene();
    expect(new MainWarm().kinds(scene, null)).toEqual([wall, page, figure, crowd, grass, course, spark].map(mainKind)); // the two walls are one kind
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
    const all = warm.kinds(scene, of);
    expect(warm.warm(renderer, scene, camera, of, mainKind(figure))).toBe(true);
    const seen = (i: number): THREE.Object3D[] => drawn[i].meshes.filter((m) => m.seen).map((m) => m.o);
    expect(seen(0)).toEqual([figure]);
    expect(drawn[0].meshes.find((m) => m.o === page)!.shown).toBe(false); // what is not drawn is not shown either
    expect(calls).toEqual(['getError after 1']);
    expect(warm.kinds(scene, of)).toEqual(all.filter((k) => k !== mainKind(figure)));
    expect(warm.warm(renderer, scene, camera, of, mainKind(figure))).toBe(false);
    expect(warm.warm(renderer, scene, camera, of, 'no such kind')).toBe(false);
    expect(drawn).toHaveLength(1);
    expect(warm.warm(renderer, scene, camera, of, mainKind(wall))).toBe(true);
    expect(seen(1)).toEqual([wall]); // the walls' kind, one draw of it
    expect(warm.kinds(scene, of)).toEqual([page, crowd, grass, course, spark].map(mainKind)); // wall2, of its kind, is marked too
    expect(warm.warm(renderer, scene, camera, of)).toBe(true); // the rest, all at once, as the build's
    expect(seen(2)).toEqual([page, crowd, grass, course, spark]);
    expect(wall2.name).toBe('wall2');
  });

  test('idempotent: a second warm draws nothing; a mesh added since, or given another material, is drawn alone; drop makes all new again', () => {
    const { scene, camera, wall, wall2 } = smallScene();
    const { renderer, drawn } = stub();
    const warm = new MainWarm(), of = sceneTarget();
    expect(warm.warm(renderer, scene, camera, of)).toBe(true);
    expect(warm.warm(renderer, scene, camera, of)).toBe(false);
    expect(warm.kinds(scene, of)).toEqual([]);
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
    expect(warm.kinds(scene, of)).toEqual([mainKind(some)]);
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

  test("the Husk herd at none, which counts its figures in its own updateMatrixWorld within the render, is drawn all the same: each of its four meshes with one instance, given at the draw after the mesh's own hook; its count and hooks put back", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const herd = new HuskHerd(4, () => []); // day 1's afternoon: no Husk out
    scene.add(herd.root, camera);
    const meshes = herd.root.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    expect(meshes.map((m) => [m.name, m.count])).toEqual(['stone', 'root', 'core', 'halo'].map((p) => [`${herd.root.name}:${p}`, 0]));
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
    const all = warm.kinds(scene, one);
    expect(warm.warm(renderer, scene, camera, one)).toBe(true); // Medium's build: every kind into a 1-sample twin
    expect(drawn[0].target!.samples).toBe(0);
    expect(warm.kinds(scene, one)).toEqual([]);
    expect(warm.kinds(scene, four)).toEqual(all); // High's target: another pipeline for every one of them
    expect(warm.kinds(scene, null)).toEqual(all); // and the canvas (the direct route)
    expect(warm.warm(renderer, scene, camera, four, mainKind(figure))).toBe(true);
    expect(drawn[1].target!.samples).toBe(4);
    expect(drawn[1].meshes.filter((m) => m.seen).map((m) => m.o)).toEqual([figure]);
    expect(warm.kinds(scene, four)).toEqual(all.filter((k) => k !== mainKind(figure)));
    expect(warm.kinds(scene, null)).toEqual(all); // the canvas's record is its own
    expect(warm.warm(renderer, scene, camera, four)).toBe(true); // the rest
    expect([warm.kinds(scene, one), warm.kinds(scene, four)]).toEqual([[], []]);
    expect(warm.warm(renderer, scene, camera, one)).toBe(false); // back to Medium: its pipelines stand, nothing twice
    expect(warm.warm(renderer, scene, camera, new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(8, 8), colorSpace: THREE.NoColorSpace }))).toBe(false); // another target of a kind warmed
    warm.drop(); // a restored context: every program and pipeline went with the lost one
    expect([warm.kinds(scene, one), warm.kinds(scene, four), warm.kinds(scene, null)]).toEqual([all, all, all]);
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
