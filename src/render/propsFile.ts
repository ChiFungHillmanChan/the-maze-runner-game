import * as THREE from 'three';
import { finish, type Steps } from './clips';
import { sumBytes } from './kitFile';

// The hand tools as one file (src/render/baked/props.bin, which npm run bake:props writes: scripts/bakeProps.ts): for each
// object its geometry, the block of the atlas it owns, and its colour image as JPEG bytes, so the page holds no model
// file and parses nothing but this.
//
// The file is a 20-byte header (little-endian u32s: PROPS_MAGIC, PROPS_VERSION, the index's length, the data's length, the
// FNV-1a 32 of the index), a JSON index padded with spaces to a multiple of 8, and the data: for each object, in the
// index's order and each at an 8-aligned offset, its positions (f32 x, y, z), normals (f32), uvs (f32 u, v), triangle
// indices (u16) and JPEG bytes, each part zero-padded to a multiple of 8. The index holds ids, cells, counts, bounds and
// offsets, and a checksum of each object's bytes; it holds no path, name or date, so baking the same models and code
// again gives the same bytes.
//
// The atlas is 2048 px square, a grid of 8 x 8 cells of 256 px. An object owns a block of 1 x 1 or 2 x 2 cells,
// `cell: [col, row, span]`. Its uvs are already remapped into its block (atlasUv) at bake time, so the page draws each
// object's image into its block and every object shares one texture.
//
// UV CONVENTION: uvs keep glTF's: v = 0 is the TOP of the image, and row 0 is the TOP row of the atlas. The page draws
// the atlas canvas with row 0 at the top and sets its texture's flipY to false, so the uvs here are used as they are.

/** The bytes "SWPR", read as a little-endian u32. */
export const PROPS_MAGIC = 0x52505753;
export const PROPS_VERSION = 1;
const HEADER = 20;

/**
 * The objects, in the order scripts/props/prompts.json lists them (a test keeps the two the same): part 4's hand tools,
 * then part 5's crops, food and goat and part 6's furniture (batch 2). An object whose clean model is not baked yet is
 * not in the file, and what draws it shows its code-built placeholder.
 */
export const TOOL_IDS = [
  'hoe', 'bowl', 'seedBag', 'wateringCan', 'bucket', 'sickle', 'basket', 'axe', 'knife', 'resinPot', 'ladle', 'mortar',
  'hammer', 'log',
] as const;
/** A thing a hand can hold or carry (render/held): part 4's tools, the first of PROP_IDS. */
export type ToolId = (typeof TOOL_IDS)[number];
/** Whether `id` is one of the tools in hand. */
export const isTool = (id: string): id is ToolId => (TOOL_IDS as readonly string[]).includes(id);
export const PROP_IDS = [
  ...TOOL_IDS,
  'cabbage', 'beanVine', 'squash', 'basketVeg', 'grainSack', 'cookPot', 'bread', 'vegPile', 'choppingBoard', 'pan',
  'goat', 'tableLong', 'tableSmall', 'bench', 'stool', 'chair', 'cot', 'chest', 'shelfJars', 'barrel', 'hangingHerbs',
  'herbRack', 'basinStand', 'lantern', 'workbench', 'toolWall', 'sawhorse', 'grindstone', 'ropeCoil', 'scrollRack',
  'writingDesk', 'pegsClothes', 'waterJug', 'mug', 'book',
] as const;
export type PropId = (typeof PROP_IDS)[number];

/** The atlas: 2048 px square, 8 x 8 cells of 256 px; each block keeps UV_INSET_PX from its edge, against mip bleed. */
export const ATLAS_PX = 2048;
export const CELL_PX = 256;
export const ATLAS_GRID = ATLAS_PX / CELL_PX;
export const UV_INSET_PX = 4;

/** One uv axis of an object's block: `t` clamped to [0, 1], then mapped into cells `at` .. `at + span`, inset from the block's edges. */
export function atlasUv(t: number, at: number, span: number): number {
  const c = Math.min(1, Math.max(0, t));
  return (at * CELL_PX + UV_INSET_PX + c * (span * CELL_PX - 2 * UV_INSET_PX)) / ATLAS_PX;
}

export type Cell = readonly [col: number, row: number, span: 1 | 2];

/**
 * The atlas cell no object is given (scripts/bakeProps assignCells keeps it free): one flat rope colour (render/propsLoad
 * paints it), which every uv of the bell rope points at (render/held), so the rope is one more instance of the tools' draw.
 */
export const ROPE_CELL: Cell = Object.freeze([7, 7, 1] as const);

export interface PropEntry {
  id: PropId;
  cell: Cell;
  tris: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

/** What the page holds: the entries in file order, each object's geometry, and each object's colour image as JPEG bytes. */
export interface Props {
  entries: readonly PropEntry[];
  geometry: ReadonlyMap<PropId, THREE.BufferGeometry>;
  images: ReadonlyMap<PropId, Uint8Array>;
}

/** An object as the bake hands it to encodeProps: its uvs already in its block (atlasUv). */
export interface BakedProp {
  id: PropId;
  cell: Cell;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  jpeg: Uint8Array;
}
export type BakedProps = readonly BakedProp[];

/** A props file the page cannot use: why (`reason`), and the URL it came from if it was fetched. */
export class PropsError extends Error {
  constructor(readonly reason: string, readonly url: string | null = null) {
    super(`props${url ? ` ${url}` : ''}: ${reason} (npm run bake:props makes it)`);
    this.name = 'PropsError';
  }
}

interface IndexEntry extends PropEntry {
  verts: number;
  jpeg: number;
  at: number;
  sum: number;
}
interface PropsIndex { entries: IndexEntry[] }

const pad8 = (n: number): number => Math.ceil(n / 8) * 8;
const isPropId = (id: unknown): id is PropId => (PROP_IDS as readonly unknown[]).includes(id);

/** Where an object's parts are, relative to its start, from its counts. */
function layout(verts: number, tris: number, jpeg: number): { pos: number; nor: number; uv: number; idx: number; img: number; size: number } {
  const pos = 0, nor = pos + pad8(verts * 12), uv = nor + pad8(verts * 12), idx = uv + pad8(verts * 8), img = idx + pad8(tris * 6);
  return { pos, nor, uv, idx, img, size: img + pad8(jpeg) };
}

function checkCell(id: string, cell: readonly number[]): void {
  const [col, row, span] = cell;
  const whole = Number.isInteger(col) && Number.isInteger(row);
  if (!whole || (span !== 1 && span !== 2) || col < 0 || row < 0 || col + span > ATLAS_GRID || row + span > ATLAS_GRID) {
    throw new PropsError(`${id} has a cell [${cell.join(', ')}] outside the ${ATLAS_GRID} x ${ATLAS_GRID} atlas`);
  }
}

/** The file for these objects. Throws a PropsError for an object the format cannot hold, naming it. */
export function encodeProps(props: BakedProps): Uint8Array {
  const seen = new Set<string>();
  const entries: IndexEntry[] = [];
  const parts: { p: BakedProp; at: number }[] = [];
  let at = 0;
  for (const p of props) {
    if (!isPropId(p.id)) throw new PropsError(`unknown object ${String(p.id)}`);
    if (seen.has(p.id)) throw new PropsError(`${p.id} is held twice`);
    seen.add(p.id);
    checkCell(p.id, p.cell);
    const [col, row, span] = p.cell;
    const verts = p.positions.length / 3;
    if (!Number.isInteger(verts) || verts === 0) throw new PropsError(`${p.id}: positions are not whole x, y, z triples`);
    if (p.normals.length !== verts * 3) throw new PropsError(`${p.id}: ${p.normals.length / 3} normals for ${verts} positions`);
    if (p.uvs.length !== verts * 2) throw new PropsError(`${p.id}: ${p.uvs.length / 2} uvs for ${verts} positions`);
    if (p.indices.length === 0 || p.indices.length % 3 !== 0) throw new PropsError(`${p.id}: ${p.indices.length} indices are not whole triangles`);
    for (const i of p.indices) if (i >= verts) throw new PropsError(`${p.id}: an index ${i} past its ${verts} vertices`);
    for (let i = 0; i < verts; i++) {
      const u = p.uvs[2 * i], v = p.uvs[2 * i + 1];
      if (!(u >= col / ATLAS_GRID && u <= (col + span) / ATLAS_GRID && v >= row / ATLAS_GRID && v <= (row + span) / ATLAS_GRID)) {
        throw new PropsError(`${p.id}: uv ${i} is outside its cell (remap it with atlasUv)`);
      }
    }
    if (p.jpeg.length < 4 || p.jpeg[0] !== 0xff || p.jpeg[1] !== 0xd8) throw new PropsError(`${p.id}: the image is not a JPEG`);

    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.positions.length; i++) {
      const a = i % 3, x = p.positions[i];
      if (!Number.isFinite(x)) throw new PropsError(`${p.id}: a position is not a number`);
      if (x < min[a]) min[a] = x;
      if (x > max[a]) max[a] = x;
    }
    const tris = p.indices.length / 3;
    const size = layout(verts, tris, p.jpeg.length).size;
    entries.push({ id: p.id, cell: [col, row, span], tris, bounds: { min, max }, verts, jpeg: p.jpeg.length, at, sum: 0 });
    parts.push({ p, at });
    at += size;
  }

  const data = new Uint8Array(at);
  parts.forEach(({ p, at: start }, k) => {
    const l = layout(p.positions.length / 3, p.indices.length / 3, p.jpeg.length);
    const put = (offset: number, a: ArrayBufferView): void => data.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), start + offset);
    put(l.pos, p.positions); put(l.nor, p.normals); put(l.uv, p.uvs); put(l.idx, p.indices); put(l.img, p.jpeg);
    entries[k].sum = sumBytes(data.subarray(start, start + l.size));
  });

  const text = new TextEncoder().encode(JSON.stringify({ entries } satisfies PropsIndex));
  const indexLength = pad8(text.length);
  const out = new Uint8Array(HEADER + indexLength + data.length);
  out.set(text, HEADER);
  out.fill(0x20, HEADER + text.length, HEADER + indexLength);
  out.set(data, HEADER + indexLength);
  const header = new DataView(out.buffer);
  header.setUint32(0, PROPS_MAGIC, true);
  header.setUint32(4, PROPS_VERSION, true);
  header.setUint32(8, indexLength, true);
  header.setUint32(12, data.length, true);
  header.setUint32(16, sumBytes(out.subarray(HEADER, HEADER + indexLength)), true);
  return out;
}

/** The opening as text, for saying what a file that is not a props file is instead. */
function opening(bytes: Uint8Array): string {
  return JSON.stringify(Array.from(new TextDecoder().decode(bytes.subarray(0, 16))).slice(0, 16).join(''));
}

/** Step 0: the header and the index, checked. */
function readIndex(file: Uint8Array): { index: PropsIndex; dataAt: number; dataLength: number } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 4 || view.getUint32(0, true) !== PROPS_MAGIC) throw new PropsError(`not a props file (it starts ${opening(file)})`);
  if (file.length < HEADER) throw new PropsError(`cut short (${file.length} of ${HEADER} bytes)`);
  const version = view.getUint32(4, true);
  if (version !== PROPS_VERSION) throw new PropsError(`version ${version}; this page reads version ${PROPS_VERSION}`);
  const indexLength = view.getUint32(8, true), dataLength = view.getUint32(12, true);
  const total = HEADER + indexLength + dataLength;
  if (file.length < total) throw new PropsError(`cut short (${file.length} of ${total} bytes)`);
  if (file.length > total) throw new PropsError(`too long (${file.length} of ${total} bytes)`);
  const text = file.subarray(HEADER, HEADER + indexLength);
  if (sumBytes(text) !== view.getUint32(16, true)) throw new PropsError('the index fails its checksum');
  let index: PropsIndex;
  try {
    index = JSON.parse(new TextDecoder().decode(text)) as PropsIndex;
  } catch {
    throw new PropsError('the index is not JSON');
  }
  if (!index || !Array.isArray(index.entries)) throw new PropsError('the index holds no entries');
  return { index, dataAt: HEADER + indexLength, dataLength };
}

/** One object read: its parts copied out of the file (nothing keeps the file alive), its checksum checked. */
function readEntry(file: Uint8Array, e: IndexEntry, dataAt: number, dataLength: number, expectAt: number): { geometry: THREE.BufferGeometry; jpeg: Uint8Array; size: number } {
  if (typeof e !== 'object' || e === null || !Array.isArray(e.cell) || e.cell.length !== 3) throw new PropsError('an entry is malformed');
  const whole = [e.verts, e.tris, e.jpeg, e.at, e.sum].every((n) => Number.isSafeInteger(n) && n >= 0);
  if (!isPropId(e.id) || !whole || e.verts === 0 || e.tris === 0) throw new PropsError(`entry ${String(e.id)} is malformed`);
  checkCell(e.id, e.cell);
  const l = layout(e.verts, e.tris, e.jpeg);
  if (e.at !== expectAt || e.at + l.size > dataLength) throw new PropsError(`${e.id} is not where the index says`);
  const start = dataAt + e.at;
  if (sumBytes(file.subarray(start, start + l.size)) !== e.sum) throw new PropsError(`${e.id} fails its checksum`);
  const copy = (offset: number, bytes: number): ArrayBuffer => new Uint8Array(file.subarray(start + offset, start + offset + bytes)).buffer;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(copy(l.pos, e.verts * 12)), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(copy(l.nor, e.verts * 12)), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(copy(l.uv, e.verts * 8)), 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(copy(l.idx, e.tris * 6)), 1));
  return { geometry, jpeg: new Uint8Array(copy(l.img, e.jpeg)), size: l.size };
}

/** The props, decoded in steps: one for the index, then one per object, so the page can yield to a frame between them. */
export function* decodePropsSteps(file: Uint8Array): Steps<Props> {
  const { index, dataAt, dataLength } = readIndex(file);
  yield;
  const entries: PropEntry[] = [];
  const geometry = new Map<PropId, THREE.BufferGeometry>();
  const images = new Map<PropId, Uint8Array>();
  let at = 0;
  for (const e of index.entries) {
    const r = readEntry(file, e, dataAt, dataLength, at);
    if (geometry.has(e.id)) throw new PropsError(`${e.id} is held twice`);
    at += r.size;
    entries.push({ id: e.id, cell: [e.cell[0], e.cell[1], e.cell[2]], tris: e.tris, bounds: e.bounds });
    geometry.set(e.id, r.geometry);
    images.set(e.id, r.jpeg);
    yield;
  }
  if (at !== dataLength) throw new PropsError(`the data is ${dataLength} bytes and the objects take ${at}`);
  return { entries, geometry, images };
}

export function decodeProps(file: Uint8Array): Props {
  return finish(decodePropsSteps(file));
}
