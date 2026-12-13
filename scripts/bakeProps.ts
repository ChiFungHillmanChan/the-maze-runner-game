// The hand tools as the file the page ships (npm run bake:props writes it, scripts/bake-props.mjs;
// tests/render/propsBake.test.ts checks it is up to date). Each cleaned model in assets/props/clean is read here by hand,
// as a glTF binary: GLTFLoader in Node fails on a model with images, and these carry a JPEG each. Only the one shape the
// clean step (scripts/props/clean.py) writes is read, one mesh of one triangle primitive with POSITION, NORMAL and
// TEXCOORD_0, indexed, and a base-colour texture embedded as a JPEG; anything else is an error naming the model.
// The models are Y-up, in metres, with the origin at the base's centre, with a continuous handle fitted on the farm hoe. A rigged model
// (scripts/props/clean_rig.py: one skinned mesh, its joints and one clip) is read with its skin, joints and clip, and is
// stood, sized and turned here (rigged), as its prompts.json entry says.
//
// Then each object is given a block of the atlas (assignCells) and its uvs are remapped into it (atlasUv), and the file is
// written by render/propsFile, which holds no path, name or date, so baking unchanged models and code again gives the
// same bytes.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { fieldHandle } from './fieldHandle';
import {
  ATLAS_GRID, PROP_IDS, ROPE_CELL, atlasUv, decodeProps, encodeProps,
  type BakedProp, type BakedRig, type Cell, type PropId,
} from '../src/render/propsFile';

/** The props file's path from the repository root. */
export const PROPS_PATH = 'src/render/baked/props.bin';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLEAN_DIR = 'assets/props/clean';

/** What one cleaned model holds: its arrays as the model has them (uvs not yet remapped) and the colour image's JPEG bytes. */
export interface CleanModel {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  jpeg: Uint8Array;
  /** A rigged model's skin, joints and clip, as the model has them (not yet stood in place: rigged does). */
  rig?: BakedRig;
}

interface Json {
  nodes?: { name?: string; mesh?: number; skin?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  skins?: { joints: number[]; inverseBindMatrices?: number }[];
  animations?: { channels: { sampler: number; target: { node?: number; path: string } }[]; samplers: { input: number; output: number; interpolation?: string }[] }[];
  meshes?: { primitives?: { attributes?: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; sparse?: unknown }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  materials?: { pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
  textures?: { source?: number }[];
  images?: { bufferView?: number; mimeType?: string }[];
}

const FLOAT = 5126, U8 = 5121, U16 = 5123, U32 = 5125;
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES: Record<number, number> = { [FLOAT]: 4, [U8]: 1, [U16]: 2, [U32]: 4 };

/** A cleaned model's glTF binary read by hand. Throws an Error that starts with `name: ` for anything it does not handle. */
export function parseCleanGlb(file: Uint8Array, name: string): CleanModel {
  const fail = (why: string): never => { throw new Error(`${name}: ${why}`); };
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 20 || view.getUint32(0, true) !== 0x46546c67) fail('not a glTF binary');
  if (view.getUint32(4, true) !== 2) fail(`glTF version ${view.getUint32(4, true)}, not 2`);
  if (view.getUint32(8, true) !== file.length) fail('the glTF binary is cut short or too long');

  let json: Json | null = null;
  let bin: Uint8Array | null = null;
  for (let at = 12; at + 8 <= file.length;) {
    const length = view.getUint32(at, true), kind = view.getUint32(at + 4, true), start = at + 8;
    if (start + length > file.length) fail('a chunk runs past the end of the glTF binary');
    if (kind === 0x4e4f534a && !json) json = JSON.parse(new TextDecoder().decode(file.subarray(start, start + length))) as Json;
    else if (kind === 0x004e4942 && !bin) bin = file.subarray(start, start + length);
    at = start + length;
  }
  if (!json) return fail('no JSON chunk');
  const doc: Json = json;

  const nodes = doc.nodes ?? [];
  const identity = (a: number[] | undefined, id: number[]): boolean => a === undefined || (a.length === id.length && a.every((x, i) => x === id[i]));
  const jointNodes = new Set((doc.skins ?? []).flatMap((sk) => sk.joints));
  for (const [k, n] of nodes.entries()) {
    if (jointNodes.has(k)) continue; // a joint stands where its rest puts it
    if (!identity(n.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) || !identity(n.translation, [0, 0, 0]) || !identity(n.rotation, [0, 0, 0, 1]) || !identity(n.scale, [1, 1, 1])) {
      fail('a node has a transform (the clean step bakes it in)');
    }
  }
  const meshes = doc.meshes ?? [];
  if (meshes.length !== 1) fail(`${meshes.length} meshes, not one`);
  const primitives = meshes[0].primitives ?? [];
  if (primitives.length !== 1) fail(`${primitives.length} primitives, not one primitive`);
  const prim = primitives[0];
  if (prim.mode !== undefined && prim.mode !== 4) fail(`primitive mode ${prim.mode}, not triangles`);
  if (!bin) return fail('no BIN chunk');
  const binary: Uint8Array = bin;

  /** The bytes of a bufferView, from `offset` in it. */
  const viewBytes = (index: number | undefined, what: string): { bytes: Uint8Array; stride: number | undefined } => {
    const bv = index === undefined ? undefined : doc.bufferViews?.[index];
    if (!bv) return fail(`${what} has no bufferView`);
    if (bv.buffer !== 0) fail(`${what} is in a buffer other than the first`);
    const from = bv.byteOffset ?? 0;
    if (from + bv.byteLength > binary.length) fail(`${what} runs past the BIN chunk`);
    return { bytes: binary.subarray(from, from + bv.byteLength), stride: bv.byteStride };
  };

  /** An accessor's values as numbers, row by row, honouring the bufferView's stride. */
  const read = (index: number | undefined, what: string, type: string, types: number[]): number[] => {
    const a = index === undefined ? undefined : doc.accessors?.[index];
    if (!a) return fail(`no ${what} accessor`);
    if (a.sparse) fail(`${what} is sparse`);
    if (a.type !== type) fail(`${what} is ${a.type}, not ${type}`);
    if (!types.includes(a.componentType)) fail(`${what} has component type ${a.componentType}`);
    const { bytes, stride } = viewBytes(a.bufferView, what);
    const n = COMPONENTS[type], size = BYTES[a.componentType], step = stride ?? n * size, base = a.byteOffset ?? 0;
    if (a.count < 1 || base + (a.count - 1) * step + n * size > bytes.length) fail(`${what} runs past its bufferView`);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out: number[] = new Array(a.count * n);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < n; c++) {
        const o = base + i * step + c * size;
        out[i * n + c] = a.componentType === FLOAT ? dv.getFloat32(o, true) : a.componentType === U32 ? dv.getUint32(o, true) : a.componentType === U16 ? dv.getUint16(o, true) : dv.getUint8(o);
      }
    }
    return out;
  };

  const attrs = prim.attributes ?? {};
  const positions = read(attrs.POSITION, 'POSITION', 'VEC3', [FLOAT]);
  const normals = read(attrs.NORMAL, 'NORMAL', 'VEC3', [FLOAT]);
  const uvs = read(attrs.TEXCOORD_0, 'TEXCOORD_0', 'VEC2', [FLOAT]);
  if (normals.length !== positions.length || uvs.length / 2 !== positions.length / 3) fail('POSITION, NORMAL and TEXCOORD_0 differ in count');
  const indices = read(prim.indices, 'indices', 'SCALAR', [U8, U16, U32]);
  let top = 0;
  for (const i of indices) if (i > top) top = i;
  if (top > 0xffff) fail(`an index ${top} does not fit u16`);
  if (indices.length % 3 !== 0) fail(`${indices.length} indices are not whole triangles`);

  const tex = prim.material === undefined ? undefined : doc.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorTexture?.index;
  const source = tex === undefined ? undefined : doc.textures?.[tex]?.source;
  const image = source === undefined ? undefined : doc.images?.[source];
  if (!image) return fail('no base-colour image');
  if (image.mimeType !== 'image/jpeg') fail(`the base-colour image is ${image.mimeType}, not image/jpeg`);
  const jpeg = viewBytes(image.bufferView, 'the base-colour image').bytes.slice();

  const out: CleanModel = { positions: Float32Array.from(positions), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), indices: Uint16Array.from(indices), jpeg };
  if (attrs.JOINTS_0 === undefined && attrs.WEIGHTS_0 === undefined) return out;

  // ---- the rig: the skin, the joints at rest and the one clip, sampled at its keys
  const verts = positions.length / 3;
  const skinJ = read(attrs.JOINTS_0, 'JOINTS_0', 'VEC4', [U8, U16]);
  const skinW = read(attrs.WEIGHTS_0, 'WEIGHTS_0', 'VEC4', [FLOAT]);
  if (skinJ.length !== verts * 4 || skinW.length !== verts * 4) fail('JOINTS_0 and WEIGHTS_0 differ in count from POSITION');
  const meshNode = nodes.findIndex((n) => n.mesh === 0);
  const skin = doc.skins?.[nodes[meshNode]?.skin ?? -1];
  if (!skin || skin.joints.length === 0 || skin.joints.length > 255) return fail('a skinned mesh with no skin of 1 to 255 joints');
  const joints = skin.joints, J = joints.length, slot = new Map(joints.map((node, k) => [node, k]));
  const parentOf = new Map<number, number>();
  nodes.forEach((n, k) => n.children?.forEach((c) => parentOf.set(c, k)));
  // A joint's parent among the joints, or −1; whatever stands above the top joints must hold no transform (checked above).
  const parents = joints.map((node) => {
    for (let at = parentOf.get(node); at !== undefined; at = parentOf.get(at)) if (slot.has(at)) return slot.get(at)!;
    return -1;
  });
  const rest = new Float32Array(J * 10);
  joints.forEach((node, k) => {
    const n = nodes[node];
    if (n.matrix) fail(`joint ${n.name ?? node} has a matrix, not a translation, rotation and scale`);
    rest.set([...(n.translation ?? [0, 0, 0]), ...(n.rotation ?? [0, 0, 0, 1]), ...(n.scale ?? [1, 1, 1])], k * 10);
  });
  const ibm = Float32Array.from(read(skin.inverseBindMatrices, 'inverseBindMatrices', 'MAT4', [FLOAT]));
  if (ibm.length !== J * 16) fail('the inverse bind matrices are not one a joint');
  const anim = doc.animations ?? [];
  if (anim.length !== 1) fail(`${anim.length} clips, not one`);
  const clip = anim[0];
  // The keys: every time any channel keys, from 0.
  const tracks = clip.channels.map((c) => {
    const smp = clip.samplers[c.sampler];
    if (!smp) return fail('a channel with no sampler');
    const n = c.target.path === 'rotation' ? 4 : 3;
    const input = read(smp.input, 'a clip\'s times', 'SCALAR', [FLOAT]);
    const output = read(smp.output, 'a clip\'s values', n === 4 ? 'VEC4' : 'VEC3', [FLOAT]);
    if (output.length !== input.length * n) fail('a clip channel has as many values as times');
    return { joint: slot.get(c.target.node ?? -1), path: c.target.path, step: smp.interpolation === 'STEP', input, output, n };
  });
  const times = [...new Set(tracks.flatMap((t) => t.input))].sort((a, b) => a - b);
  if (times.length === 0 || times[0] !== 0) fail('the clip does not start at 0');
  const K = times.length, rotations = new Float32Array(K * J * 4), translations = new Float32Array(K * J * 3);
  for (let k = 0; k < K; k++) for (let j = 0; j < J; j++) {
    rotations.set(rest.subarray(j * 10 + 3, j * 10 + 7), (k * J + j) * 4);
    translations.set(rest.subarray(j * 10, j * 10 + 3), (k * J + j) * 3);
  }
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  for (const t of tracks) {
    if (t.joint === undefined || t.path === 'weights') continue;
    if (t.path === 'scale') {
      // A clip that scales a joint is not read: these keep their scale (the walk's are all 1).
      if (t.output.some((x) => Math.abs(x - 1) > 1e-3)) fail('the clip scales a joint');
      continue;
    }
    times.forEach((time, k) => {
      let i = 0;
      while (i + 1 < t.input.length && t.input[i + 1] <= time) i++;
      const j = Math.min(i + 1, t.input.length - 1), span = t.input[j] - t.input[i];
      const f = t.step || span <= 0 || time <= t.input[i] ? 0 : Math.min(1, (time - t.input[i]) / span);
      if (t.n === 4) {
        qa.fromArray(t.output, i * 4).slerp(qb.fromArray(t.output, j * 4), f);
        rotations.set([qa.x, qa.y, qa.z, qa.w], (k * J + t.joint!) * 4);
      } else {
        const at = (k * J + t.joint!) * 3;
        for (let c = 0; c < 3; c++) translations[at + c] = t.output[i * 3 + c] + (t.output[j * 3 + c] - t.output[i * 3 + c]) * f;
      }
    });
  }
  // Four joints a vertex, their weights in 255ths summing to 255.
  const skinJoints = new Uint8Array(verts * 4), skinWeights = new Uint8Array(verts * 4);
  for (let v = 0; v < verts; v++) {
    let sum = 0;
    for (let c = 0; c < 4; c++) sum += Math.max(0, skinW[v * 4 + c]);
    if (!(sum > 0)) fail(`vertex ${v} has no weight`);
    let given = 0, most = 0;
    for (let c = 0; c < 4; c++) {
      const w = Math.round((Math.max(0, skinW[v * 4 + c]) / sum) * 255);
      skinJoints[v * 4 + c] = w > 0 ? skinJ[v * 4 + c] : 0;
      skinWeights[v * 4 + c] = w;
      given += w;
      if (w > skinWeights[v * 4 + most]) most = c;
    }
    skinWeights[v * 4 + most] += 255 - given;
    for (let c = 0; c < 4; c++) if (skinJoints[v * 4 + c] >= J) fail(`vertex ${v} is skinned to joint ${skinJoints[v * 4 + c]} of ${J}`);
  }
  out.rig = {
    names: joints.map((node) => (nodes[node].name ?? `joint${node}`).replace(/^tripo::/, '')), parents, rest, ibm,
    root: new Float32Array(new THREE.Matrix4().toArray()), times: Float32Array.from(times), rotations, translations, stride: 1,
    skinJoints, skinWeights,
  };
  return out;
}

/** The joints' places in the object at key `k` of `rig` (root × parents × own), column-major, 16 a joint. */
export function rigPose(rig: BakedRig, k: number): Float32Array {
  const J = rig.names.length, out = new Float32Array(J * 16), done = new Uint8Array(J);
  const root = new THREE.Matrix4().fromArray(rig.root), m = new THREE.Matrix4(), p = new THREE.Matrix4();
  const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const place = (j: number): void => {
    if (done[j]) return;
    const parent = rig.parents[j];
    if (parent >= 0) place(parent);
    t.fromArray(rig.translations, (k * J + j) * 3);
    q.fromArray(rig.rotations, (k * J + j) * 4);
    s.fromArray(rig.rest, j * 10 + 7);
    m.compose(t, q, s);
    if (parent >= 0) p.fromArray(out, parent * 16);
    else p.copy(root);
    p.multiply(m).toArray(out, j * 16);
    done[j] = 1;
  };
  for (let j = 0; j < J; j++) place(j);
  return out;
}

/**
 * A rigged model stood where a clean static model stands (scripts/props/clean.py): turned `turn` degrees about the
 * vertical, sized so its `axis` (its longest side, or its height) is `size` m, its bounds' bottom middle at the origin.
 * The vertices and normals are moved; the skeleton follows by its root and its inverse bind matrices, so a skinned vertex
 * lands where the same move puts it. Its stride (metres a loop of the clip) is measured from its hooves (the joints
 * whose names end Limb_3): see below.
 */
export function rigged(m: CleanModel, place: { size: number; axis: string; turn?: number }): CleanModel {
  const rig = m.rig!;
  const turn = new THREE.Matrix4().makeRotationY(((place.turn ?? 0) * Math.PI) / 180);
  const pos = new THREE.Vector3(), box = new THREE.Box3();
  for (let i = 0; i < m.positions.length; i += 3) box.expandByPoint(pos.fromArray(m.positions, i).applyMatrix4(turn));
  const dim = box.getSize(new THREE.Vector3()), along = place.axis === 'height' ? dim.y : Math.max(dim.x, dim.y, dim.z);
  const k = along > 0 ? place.size / along : 1;
  const M = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)).multiply(turn);
  const positions = new Float32Array(m.positions.length), normals = new Float32Array(m.normals.length), nor = new THREE.Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    pos.fromArray(m.positions, i).applyMatrix4(M).toArray(positions, i);
    nor.fromArray(m.normals, i).transformDirection(turn).toArray(normals, i);
  }
  const inv = M.clone().invert(), ibm = new Float32Array(rig.ibm.length), b = new THREE.Matrix4();
  for (let j = 0; j < rig.names.length; j++) b.fromArray(rig.ibm, j * 16).multiply(inv).toArray(ibm, j * 16);
  const root = new Float32Array(16);
  new THREE.Matrix4().fromArray(rig.root).premultiply(M).toArray(root);
  const out: BakedRig = { ...rig, ibm, root };
  // The stride: a hoof on the ground sweeps back (−z) as far as the body goes while it is down, so the body goes its
  // sweep over the share of the loop it spends sweeping back (its duty): stride = sweep / duty, the mean of the hooves'.
  const hooves = rig.names.map((n, j) => (/Limb_3$/.test(n) ? j : -1)).filter((j) => j >= 0);
  const K = rig.times.length, zs = new Float64Array(K);
  let sum = 0;
  for (const j of hooves) {
    for (let key = 0; key < K; key++) zs[key] = rigPose(out, key)[j * 16 + 14];
    let lo = Infinity, hi = -Infinity, back = 0;
    for (let key = 0; key < K; key++) {
      lo = Math.min(lo, zs[key]);
      hi = Math.max(hi, zs[key]);
      if (key > 0 && zs[key] < zs[key - 1]) back += rig.times[key] - rig.times[key - 1];
    }
    const duty = back / rig.times[K - 1];
    sum += duty > 0 ? (hi - lo) / duty : 0;
  }
  out.stride = hooves.length > 0 && sum > 0 ? Math.fround(sum / hooves.length) : 1;
  return { ...m, positions, normals, rig: out };
}

/**
 * Each object's block of the atlas: the 2-blocks first, then the 1-blocks, each group in the order given, each taking the
 * first free block scanning rows top to bottom and columns left to right. The same objects always get the same cells.
 * The rope's cell (ROPE_CELL, the bell rope's flat colour) is never given.
 */
export function assignCells<T extends { id: PropId; span: 1 | 2 }>(items: readonly T[]): Map<PropId, Cell> {
  const taken = Array.from({ length: ATLAS_GRID }, () => new Array<boolean>(ATLAS_GRID).fill(false));
  taken[ROPE_CELL[1]][ROPE_CELL[0]] = true;
  const cells = new Map<PropId, Cell>();
  for (const span of [2, 1] as const) {
    for (const item of items.filter((it) => it.span === span)) {
      let placed = false;
      for (let row = 0; row + span <= ATLAS_GRID && !placed; row++) {
        for (let col = 0; col + span <= ATLAS_GRID && !placed; col++) {
          let free = true;
          for (let r = row; r < row + span; r++) for (let c = col; c < col + span; c++) if (taken[r][c]) free = false;
          if (!free) continue;
          for (let r = row; r < row + span; r++) for (let c = col; c < col + span; c++) taken[r][c] = true;
          cells.set(item.id, [col, row, span]);
          placed = true;
        }
      }
      if (!placed) throw new Error(`${item.id}: no free ${span} x ${span} block left in the atlas`);
    }
  }
  return cells;
}

/** The objects as they are baked: each clean model present in `dir` (from the repository root), in prompts.json order, with its cell. */
export function propsFromModels(dir = CLEAN_DIR): BakedProp[] {
  const prompts = JSON.parse(readFileSync(resolve(ROOT, 'scripts/props/prompts.json'), 'utf8')) as { id: PropId; cell: 1 | 2; size: number; axis: string; turn?: number }[];
  if (prompts.map((p) => p.id).join() !== PROP_IDS.join()) throw new Error('scripts/props/prompts.json and PROP_IDS in render/propsFile name different objects');
  const present = prompts.filter((p) => existsSync(resolve(ROOT, dir, `${p.id}.glb`)));
  const cells = assignCells(present.map((p) => ({ id: p.id, span: p.cell })));
  return present.map((p): BakedProp => {
    const file = readFileSync(resolve(ROOT, dir, `${p.id}.glb`));
    const read = parseCleanGlb(new Uint8Array(file.buffer, file.byteOffset, file.byteLength), p.id);
    const m = read.rig ? rigged(read, p) : p.id === 'hoe' ? fieldHandle(read) : read;
    const cell = cells.get(p.id)!;
    const [col, row, span] = cell;
    const uvs = new Float32Array(m.uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      uvs[i] = atlasUv(m.uvs[i], col, span);
      uvs[i + 1] = atlasUv(m.uvs[i + 1], row, span);
    }
    return { id: p.id, cell, positions: m.positions, normals: m.normals, uvs, indices: m.indices, jpeg: m.jpeg, ...(m.rig ? { rig: m.rig } : {}) };
  });
}

/** The props file baked from the clean models, and its path. It is decoded again before it is handed back, and a file that is not the objects it was made from, bit for bit, is never written. */
export async function bakedProps(): Promise<{ path: string; bytes: Uint8Array }> {
  const props = propsFromModels();
  const bytes = encodeProps(props);
  const back = decodeProps(bytes);
  const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.prototype.every.call(a, (x: number, i: number) => x === b[i]);
  props.forEach((p, k) => {
    const g = back.geometry.get(p.id);
    const ok = g && back.entries[k]?.id === p.id && same(g.getAttribute('position').array, p.positions) && same(g.getAttribute('normal').array, p.normals)
      && same(g.getAttribute('uv').array, p.uvs) && same(g.getIndex()!.array, p.indices) && same(back.images.get(p.id)!, p.jpeg);
    if (!ok) throw new Error(`props: the decoded ${p.id} differs from the one baked`);
  });
  if (back.entries.length !== props.length) throw new Error('props: the decoded file holds a different number of objects');
  return { path: PROPS_PATH, bytes };
}
