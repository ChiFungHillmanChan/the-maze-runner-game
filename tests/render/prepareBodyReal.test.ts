import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { expect, test, vi } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { prepareBody, weldPart } from '../../src/render/characters';

// prepareBody on the real packed bodies: the template it makes is pinned, so making it cheaper cannot change it.

function parseGlb(file: string) {
  const buf = readFileSync(`public/characters/${file}`);
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

/** FNV-1a over a typed array's bytes. */
function fnv(a: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }): number {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h;
}

/** Everything a template is: its attributes (each hashed), its index, its parts and its root scale. */
function fingerprint(scene: THREE.Object3D) {
  const t = prepareBody(scene);
  const g = t.mesh.geometry;
  return {
    attributes: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [a.count, a.itemSize, fnv(a.array as Float32Array)]])),
    index: [g.index!.count, fnv(g.index!.array as Uint16Array)],
    parts: t.parts,
    scale: t.root.scale.x,
  };
}

/**
 * FNV-1a of each array's bytes. First measured on the code before prepareBody was made cheaper; measured again after
 * the weld and the grow (stage 4 Task 3): each part welded and its normals recomputed, the bind pose PROPORTIONS.grow
 * times as tall.
 */
const PINNED: Record<string, unknown> = {
  Casual_Male: {"attributes":{"position":[3423,3,3615315988],"normal":[3423,3,1697662716],"skinIndex":[3423,4,270576234],"skinWeight":[3423,4,1833998026],"part":[3423,1,3893838981],"color":[3423,3,3313881363]},"index":[19476,3609119326],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.6015579500448848},
  Casual_Female: {"attributes":{"position":[3469,3,1105667861],"normal":[3469,3,4147186221],"skinIndex":[3469,4,3158392698],"skinWeight":[3469,4,2764600202],"part":[3469,1,2197603619],"color":[3469,3,1791550147]},"index":[19872,433226672],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.624231441038879},
  Casual2_Male: {"attributes":{"position":[1724,3,474625999],"normal":[1724,3,4112544421],"skinIndex":[1724,4,3068282710],"skinWeight":[1724,4,884492156],"part":[1724,1,198607478],"color":[1724,3,875596589]},"index":[9648,2607633846],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.6241891781594587},
  Casual2_Female: {"attributes":{"position":[3530,3,2284372819],"normal":[3530,3,1838108530],"skinIndex":[3530,4,2942792806],"skinWeight":[3530,4,1834496060],"part":[3530,1,4218004216],"color":[3530,3,2478353005]},"index":[20256,2535696722],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.624231441038879},
  Casual3_Male: {"attributes":{"position":[2614,3,3731846798],"normal":[2614,3,4204410048],"skinIndex":[2614,4,3495717506],"skinWeight":[2614,4,3399624373],"part":[2614,1,2183075421],"color":[2614,3,955935557]},"index":[14760,4183281100],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.6241891781594587},
  Casual3_Female: {"attributes":{"position":[4407,3,2296651055],"normal":[4407,3,1664320152],"skinIndex":[4407,4,2752271829],"skinWeight":[4407,4,1288191528],"part":[4407,1,1490261384],"color":[4407,3,2660048462]},"index":[25332,3432804491],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.6242314874847517},
  Worker_Male: {"attributes":{"position":[1446,3,1192668716],"normal":[1446,3,3850569526],"skinIndex":[1446,4,2235289517],"skinWeight":[1446,4,1151191165],"part":[1446,1,853246634],"color":[1446,3,2096687062]},"index":[7572,3115127416],"parts":["Skin","Shirt","Vest","Pants","Hat","Face"],"scale":0.5996787494824598},
  Worker_Female: {"attributes":{"position":[3150,3,1771314840],"normal":[3150,3,2843405797],"skinIndex":[3150,4,4100483181],"skinWeight":[3150,4,1365242237],"part":[3150,1,2496263098],"color":[3150,3,4065938486]},"index":[17568,1992596735],"parts":["Skin","Shirt","Vest","Pants","Hat","Face","Hair"],"scale":0.5833739290272086},
  Doctor_Male: {"attributes":{"position":[3430,3,1624871865],"normal":[3430,3,4055849402],"skinIndex":[3430,4,2578877538],"skinWeight":[3430,4,3006317329],"part":[3430,1,3816775893],"color":[3430,3,2628311263]},"index":[19494,1299687215],"parts":["Hair","Face","Skin","Main","Black","Brown"],"scale":0.6015579497079074},
  Doctor_Female: {"attributes":{"position":[4448,3,653922417],"normal":[4448,3,2818930665],"skinIndex":[4448,4,3664299442],"skinWeight":[4448,4,2291264593],"part":[4448,1,2788098813],"color":[4448,3,172168970]},"index":[25590,3436036625],"parts":["Hair","Face","Skin","Main","Black","Brown"],"scale":0.6242314406760207},
  Chef_Male: {"attributes":{"position":[2888,3,3966111577],"normal":[2888,3,1841221637],"skinIndex":[2888,4,1869184315],"skinWeight":[2888,4,2498096351],"part":[2888,1,1169580572],"color":[2888,3,4093258804]},"index":[16356,3633503714],"parts":["Skin","Clothes","Band","DarkClothes","Face","Hair"],"scale":0.6241891317198819},
  Chef_Female: {"attributes":{"position":[4575,3,2000575975],"normal":[4575,3,1022837882],"skinIndex":[4575,4,3588520140],"skinWeight":[4575,4,514216126],"part":[4575,1,1326991977],"color":[4575,3,3563457926]},"index":[26304,3907224439],"parts":["Skin","Clothes","Band","DarkClothes","Face","Hair"],"scale":0.624231441038879},
  Suit_Male: {"attributes":{"position":[3504,3,3676474628],"normal":[3504,3,39771964],"skinIndex":[3504,4,3045858054],"skinWeight":[3504,4,2792931182],"part":[3504,1,2708288064],"color":[3504,3,3127856934]},"index":[19554,2914212896],"parts":["Skin","Black","Belt","Shirt","Details","Face","Hair"],"scale":0.6015579500448848},
  Suit_Female: {"attributes":{"position":[3627,3,1130407274],"normal":[3627,3,3971739863],"skinIndex":[3627,4,2850260417],"skinWeight":[3627,4,2393264239],"part":[3627,1,2004743902],"color":[3627,3,3662383607]},"index":[20430,2900128642],"parts":["Skin","Black","Belt","Shirt","Details","Face","Hair"],"scale":0.624231441038879},
  OldClassy_Male: {"attributes":{"position":[2834,3,287722348],"normal":[2834,3,3182404380],"skinIndex":[2834,4,2495404722],"skinWeight":[2834,4,1382694499],"part":[2834,1,1746977424],"color":[2834,3,574986142]},"index":[15720,1761051171],"parts":["Skin","Pants","Shirt","Detail","Belt","Face","Hair"],"scale":0.6241891781594587},
  OldClassy_Female: {"attributes":{"position":[3626,3,524390712],"normal":[3626,3,2620490791],"skinIndex":[3626,4,3839816690],"skinWeight":[3626,4,3227430243],"part":[3626,1,3877369696],"color":[3626,3,3039760686]},"index":[20448,1855886371],"parts":["Skin","Pants","Shirt","Detail","Belt","Face","Hair"],"scale":0.624231441038879},
};

test('each real body makes the template it always made', async () => {
  const out: Record<string, unknown> = {};
  for (const id of BODY_IDS) out[id] = fingerprint((await parseGlb(`${id}.glb`)).scene);
  expect(Object.keys(out)).toEqual(BODY_IDS);
  expect(Object.keys(PINNED).length).toBe(BODY_IDS.length);
  for (const id of BODY_IDS) {
    const got = out[id] as ReturnType<typeof fingerprint>, want = PINNED[id] as ReturnType<typeof fingerprint>;
    expect(got.attributes, id).toEqual(want.attributes);
    expect(got.index, id).toEqual(want.index);
    expect(got.parts, id).toEqual(want.parts);
    expect(got.scale, id).toBeCloseTo(want.scale, 6);
  }
});

test('a body\'s bounds from its parts\' accessor min and max are its vertices\' bounds, to 1e-6', async () => {
  for (const id of BODY_IDS) {
    const prims: THREE.SkinnedMesh[] = [];
    (await parseGlb(`${id}.glb`)).scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) prims.push(o as THREE.SkinnedMesh); });
    const fromParts = new THREE.Box3(), fromVertices = new THREE.Box3();
    for (const m of prims) {
      expect(m.geometry.boundingBox, id).not.toBeNull();
      fromParts.union(m.geometry.boundingBox!);
      fromVertices.union(new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute));
    }
    for (const k of ['x', 'y', 'z'] as const) {
      expect(fromParts.min[k], `${id} min ${k}`).toBeCloseTo(fromVertices.min[k], 6);
      expect(fromParts.max[k], `${id} max ${k}`).toBeCloseTo(fromVertices.max[k], 6);
    }
  }
});

test('no real body\'s bind bounds are read from its vertices: every part has its box and none has morph targets', async () => {
  const vertexPass = vi.spyOn(THREE.Box3.prototype, 'setFromBufferAttribute');
  try {
    for (const id of BODY_IDS) {
      const { scene } = await parseGlb(`${id}.glb`);
      scene.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (m.isSkinnedMesh) expect(m.geometry.morphAttributes.position, id).toBeUndefined();
      });
      prepareBody(scene);
    }
    expect(vertexPass).not.toHaveBeenCalled();
  } finally {
    vertexPass.mockRestore();
  }
});

/** A real body's skinned parts, as GLTFLoader gives them. */
function partsOf(scene: THREE.Object3D): THREE.SkinnedMesh[] {
  const prims: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) prims.push(o as THREE.SkinnedMesh); });
  return prims;
}

/** A part as prepareBody takes it: the attributes a figure draws with, on the part's own index. */
function kept(m: THREE.SkinnedMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(name, m.geometry.getAttribute(name));
  g.setIndex(m.geometry.index);
  return g;
}

function withoutNormal(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  out.deleteAttribute('normal');
  return out;
}

test('the weld is three\'s mergeVertices at 1e-4 on every part of every body', async () => {
  for (const id of BODY_IDS) {
    const { scene } = await parseGlb(`${id}.glb`);
    let welded = 0, flat = 0, corners = 0;
    for (const m of partsOf(scene)) {
      const name = `${id} ${(m.material as THREE.Material).name}`;
      const g = kept(m);
      const got = weldPart(g), want = mergeVertices(withoutNormal(g), 1e-4);
      expect(got.getAttribute('position').count, name).toBe(want.getAttribute('position').count);
      for (const a of ['position', 'skinIndex', 'skinWeight']) {
        expect(Array.from(got.getAttribute(a).array), `${name} ${a}`).toEqual(Array.from(want.getAttribute(a).array));
      }
      expect(Array.from(got.index!.array), name).toEqual(Array.from(want.index!.array));
      welded += got.getAttribute('position').count;
      flat += g.getAttribute('position').count;
      corners += g.index!.count;
    }
    // The whole template is the welded parts: fewer vertices than the parts as stored, the same triangles.
    const t = prepareBody(scene);
    expect(t.mesh.geometry.getAttribute('position').count, id).toBe(welded);
    expect(welded, id).toBeLessThan(flat);
    expect(t.mesh.geometry.index!.count, id).toBe(corners);
  }
});

test('every real body\'s normals are unit length and finite', async () => {
  for (const id of BODY_IDS) {
    const normal = prepareBody((await parseGlb(`${id}.glb`)).scene).mesh.geometry.getAttribute('normal');
    const bad: number[] = [];
    for (let v = 0; v < normal.count; v++) {
      const length = Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v));
      if (!(Math.abs(length - 1) <= 1e-3)) bad.push(v); // NaN fails too
    }
    expect(bad.slice(0, 10), `${id}: ${bad.length} of ${normal.count}`).toEqual([]);
  }
});
