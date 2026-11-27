import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test, vi } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { prepareBody } from '../../src/render/characters';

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

/** Measured on the code before prepareBody was made cheaper (FNV-1a of each array's bytes). */
const PINNED: Record<string, unknown> = {
  Casual_Male: {"attributes":{"position":[8804,3,2216267681],"normal":[8804,3,1552969535],"skinIndex":[8804,4,4247446605],"skinWeight":[8804,4,1877337225],"part":[8804,1,3163517333],"color":[8804,3,3300778337]},"index":[19476,702061679],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.5262974191118852},
  Casual_Female: {"attributes":{"position":[8958,3,1400545322],"normal":[8958,3,635726240],"skinIndex":[8958,4,803665405],"skinWeight":[8958,4,2462944713],"part":[8958,1,1808975015],"color":[8958,3,3564659553]},"index":[19872,2429539613],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.5461342441285031},
  Casual2_Male: {"attributes":{"position":[5390,3,3392084963],"normal":[5390,3,1640303863],"skinIndex":[5390,4,2799185601],"skinWeight":[5390,4,4210945265],"part":[5390,1,1800779427],"color":[5390,3,1827577657]},"index":[9648,1104635815],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.5460972687309351},
  Casual2_Female: {"attributes":{"position":[9090,3,3285511695],"normal":[9090,3,1117813504],"skinIndex":[9090,4,880092193],"skinWeight":[9090,4,2072884593],"part":[9090,1,4193422847],"color":[9090,3,1609194225]},"index":[20256,1646148211],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.5461342441285031},
  Casual3_Male: {"attributes":{"position":[7098,3,3806774407],"normal":[7098,3,1504493927],"skinIndex":[7098,4,1363295961],"skinWeight":[7098,4,3496447253],"part":[7098,1,1928767751],"color":[7098,3,385488081]},"index":[14760,2717892186],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.5460972687309351},
  Casual3_Female: {"attributes":{"position":[10758,3,1469039123],"normal":[10758,3,4233654295],"skinIndex":[10758,4,4115811705],"skinWeight":[10758,4,2045541525],"part":[10758,1,335665387],"color":[10758,3,413849697]},"index":[25332,3085088532],"parts":["Skin","Shirt","Pants","Belt","Face","Hair"],"scale":0.5461342847635623},
  Worker_Male: {"attributes":{"position":[4620,3,104340442],"normal":[4620,3,3936626299],"skinIndex":[4620,4,2847750385],"skinWeight":[4620,4,4110583373],"part":[4620,1,374639041],"color":[4620,3,2368612125]},"index":[7572,4219949770],"parts":["Skin","Shirt","Vest","Pants","Hat","Face"],"scale":0.5246533241316359},
  Worker_Female: {"attributes":{"position":[8374,3,2483759181],"normal":[8374,3,4198645917],"skinIndex":[8374,4,526809889],"skinWeight":[8374,4,2223841421],"part":[8374,1,2326788479],"color":[8374,3,950673897]},"index":[17568,2385308025],"parts":["Skin","Shirt","Vest","Pants","Hat","Face","Hair"],"scale":0.5103883893501389},
  Doctor_Male: {"attributes":{"position":[8814,3,944013267],"normal":[8814,3,793844033],"skinIndex":[8814,4,837806115],"skinWeight":[8814,4,3852099009],"part":[8814,1,3114188405],"color":[8814,3,1849029101]},"index":[19494,1086363997],"parts":["Hair","Face","Skin","Main","Black","Brown"],"scale":0.5262974188170668},
  Doctor_Female: {"attributes":{"position":[10924,3,848457852],"normal":[10924,3,4119916040],"skinIndex":[10924,4,3928389747],"skinWeight":[10924,4,1536998273],"part":[10924,1,1361335277],"color":[10924,3,2410719233]},"index":[25590,873226563],"parts":["Hair","Face","Skin","Main","Black","Brown"],"scale":0.5461342438110417},
  Chef_Male: {"attributes":{"position":[8014,3,2429129122],"normal":[8014,3,3944823050],"skinIndex":[8014,4,1570292597],"skinWeight":[8014,4,3615404082],"part":[8014,1,657624161],"color":[8014,3,1225765217]},"index":[16356,237479191],"parts":["Skin","Clothes","Band","DarkClothes","Face","Hair"],"scale":0.5460972281013841},
  Chef_Female: {"attributes":{"position":[11240,3,4135923212],"normal":[11240,3,807290909],"skinIndex":[11240,4,4270853669],"skinWeight":[11240,4,769808242],"part":[11240,1,970243203],"color":[11240,3,2556417257]},"index":[26304,1993360012],"parts":["Skin","Clothes","Band","DarkClothes","Face","Hair"],"scale":0.5461342441285031},
  Suit_Male: {"attributes":{"position":[8854,3,3644854433],"normal":[8854,3,1784065998],"skinIndex":[8854,4,185945443],"skinWeight":[8854,4,3820068037],"part":[8854,1,1368896639],"color":[8854,3,3654568721]},"index":[19554,4128801692],"parts":["Skin","Black","Belt","Shirt","Details","Face","Hair"],"scale":0.5262974191118852},
  Suit_Female: {"attributes":{"position":[9200,3,1416789043],"normal":[9200,3,374556237],"skinIndex":[9200,4,671085075],"skinWeight":[9200,4,1351797765],"part":[9200,1,1816134823],"color":[9200,3,3506472557]},"index":[20430,3885103007],"parts":["Skin","Black","Belt","Shirt","Details","Face","Hair"],"scale":0.5461342441285031},
  OldClassy_Male: {"attributes":{"position":[7519,3,2679374233],"normal":[7519,3,2863439370],"skinIndex":[7519,4,3555971194],"skinWeight":[7519,4,2610518156],"part":[7519,1,3523590819],"color":[7519,3,3193137807]},"index":[15720,1301402103],"parts":["Skin","Pants","Shirt","Detail","Belt","Face","Hair"],"scale":0.5460972687309351},
  OldClassy_Female: {"attributes":{"position":[9210,3,1998597319],"normal":[9210,3,3587237176],"skinIndex":[9210,4,4195376381],"skinWeight":[9210,4,3950383825],"part":[9210,1,243817703],"color":[9210,3,2201514049]},"index":[20448,1966095518],"parts":["Skin","Pants","Shirt","Detail","Belt","Face","Hair"],"scale":0.5461342441285031},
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
