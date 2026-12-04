// The hand tools as the file the page ships (npm run bake:props writes it, scripts/bake-props.mjs;
// tests/render/propsBake.test.ts checks it is up to date). Each cleaned model in assets/props/clean is read here by hand,
// as a glTF binary: GLTFLoader in Node fails on a model with images, and these carry a JPEG each. Only the one shape the
// clean step (scripts/props/clean.py) writes is read, one mesh of one triangle primitive with POSITION, NORMAL and
// TEXCOORD_0, indexed, and a base-colour texture embedded as a JPEG; anything else is an error naming the model.
// The models are Y-up, in metres, with the origin at the base's centre, and are baked as they are.
//
// Then each object is given a block of the atlas (assignCells) and its uvs are remapped into it (atlasUv), and the file is
// written by render/propsFile, which holds no path, name or date, so baking unchanged models and code again gives the
// same bytes.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ATLAS_GRID, PROP_IDS, ROPE_CELL, atlasUv, decodeProps, encodeProps,
  type BakedProp, type Cell, type PropId,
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
}

interface Json {
  nodes?: { mesh?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { primitives?: { attributes?: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; sparse?: unknown }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  materials?: { pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
  textures?: { source?: number }[];
  images?: { bufferView?: number; mimeType?: string }[];
}

const FLOAT = 5126, U8 = 5121, U16 = 5123, U32 = 5125;
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 };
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
  for (const n of nodes) {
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

  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), indices: Uint16Array.from(indices), jpeg };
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
  const prompts = JSON.parse(readFileSync(resolve(ROOT, 'scripts/props/prompts.json'), 'utf8')) as { id: PropId; cell: 1 | 2 }[];
  if (prompts.map((p) => p.id).join() !== PROP_IDS.join()) throw new Error('scripts/props/prompts.json and PROP_IDS in render/propsFile name different objects');
  const present = prompts.filter((p) => existsSync(resolve(ROOT, dir, `${p.id}.glb`)));
  const cells = assignCells(present.map((p) => ({ id: p.id, span: p.cell })));
  return present.map((p): BakedProp => {
    const file = readFileSync(resolve(ROOT, dir, `${p.id}.glb`));
    const m = parseCleanGlb(new Uint8Array(file.buffer, file.byteOffset, file.byteLength), p.id);
    const cell = cells.get(p.id)!;
    const [col, row, span] = cell;
    const uvs = new Float32Array(m.uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      uvs[i] = atlasUv(m.uvs[i], col, span);
      uvs[i + 1] = atlasUv(m.uvs[i + 1], row, span);
    }
    return { id: p.id, cell, positions: m.positions, normals: m.normals, uvs, indices: m.indices, jpeg: m.jpeg };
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
