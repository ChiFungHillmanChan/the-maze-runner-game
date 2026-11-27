import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeAttributes } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CONFIG } from '../config';
import type { BodyId, Palette } from '../people/bodies';
import { codeClip, codeClipYielding, finish, type CodeClipName, type Steps, type Turn } from './clips';

// The people's figures: the packed bodies (public/characters, scripts/pack-characters.mjs) made into one skinned draw
// each, tinted per person by vertex colour, and the clips they move with.

/** What a figure can be doing. Every animation goes through CLIP_NAMES. */
export type Motion =
  | 'idle' | 'walk' | 'jog' | 'crouchWalk' | 'talk' | 'chop' | 'dig' | 'carry' | 'sit' | 'lie' | 'hurt' | 'pickUp';

/**
 * The one clip-name map: each motion's clip in anims.glb, or `code:<name>` for one built in code (render/clips). The
 * pack has no lying, hurt or carrying clips as such: Death ends lying, RecieveHit (the pack's spelling) is a flinch,
 * Walk_Carry carries.
 */
export const CLIP_NAMES: Record<Motion, string> = {
  idle: 'Idle',
  walk: 'Walk',
  jog: 'Run',
  crouchWalk: 'code:crouchWalk',
  talk: 'code:talk',
  chop: 'code:chop',
  dig: 'code:dig',
  carry: 'Walk_Carry',
  sit: 'SitDown',
  lie: 'Death',
  hurt: 'RecieveHit',
  pickUp: 'PickUp',
};

/** Motions played once and held on their last frame: sat down, lying. */
export const HOLD_LAST = new Set<Motion>(['sit', 'lie']);

const CODE_PREFIX = 'code:';

/** The face's eyes and brows, the same on everyone: the pack ships them white, which reads as blank eyes. */
export const FEATURE_COLOUR = 0x1e1612;

/** What colour a part takes: one of the person's palette, FEATURE_COLOUR, or the pack's own (keep). */
export type PartRole = keyof Palette | 'features' | 'keep';

/**
 * Each of the pack's part materials, by name, and the colour it takes. Every part of the sixteen bodies is here
 * (tests/render/characterFiles checks); a name not here keeps the pack's colour, as Eyes does.
 */
export const PART_ROLE: Record<string, PartRole> = {
  Skin: 'skin',
  Hair: 'hair',
  Eyebrows: 'hair',
  Face: 'features',
  Eyes: 'keep',
  // Tops: Chef's jacket is Clothes, Doctor's coat Main.
  Shirt: 'shirt',
  Vest: 'shirt',
  Coat: 'shirt',
  Jacket: 'shirt',
  Clothes: 'shirt',
  Main: 'shirt',
  // Legs: Chef's DarkClothes and Doctor's Brown are trousers; Suit's Black is the whole suit, jacket and trousers
  // (on Doctor, Black is the strip of shirt the open coat shows).
  Pants: 'trousers',
  DarkClothes: 'trousers',
  Brown: 'trousers',
  Black: 'trousers',
  // Small things: Chef's Band is a neckerchief, Suit's Details a tie, OldClassy's Detail braces.
  Belt: 'accent',
  Hat: 'accent',
  Shoes: 'accent',
  Tie: 'accent',
  Apron: 'accent',
  Band: 'accent',
  Details: 'accent',
  Detail: 'accent',
};

function roleOf(part: string): PartRole {
  return Object.hasOwn(PART_ROLE, part) ? PART_ROLE[part] : 'keep';
}

/** A body ready to copy: one skinned mesh under `root`, its vertices marked with their part (an index into `parts`). */
export interface BodyTemplate {
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  /** The source part materials' names, in the order the `part` attribute indexes them. */
  parts: readonly string[];
}

/** A body's one material: flat-shaded, coloured by its vertices. Each body has its own; the kit (render/kitFile) makes it so too. */
export function figureMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true });
}

function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/** The attributes a figure draws with; anything else a primitive carries is dropped. */
const KEPT = ['position', 'normal', 'skinIndex', 'skinWeight'] as const;

/**
 * The bounds of the merged bind pose. GLTFLoader gives each part the box of its POSITION accessor's min and max, and
 * the union of those is the box of every vertex, so the pass over the merged vertices is only the fallback, for a part
 * built without one or one with morph targets (GLTFLoader widens its box by them).
 */
function bindBounds(prims: readonly THREE.SkinnedMesh[], merged: THREE.BufferGeometry): THREE.Box3 {
  const box = new THREE.Box3();
  for (const m of prims) {
    // A part with morph targets has a box GLTFLoader widened by them, which is not its bind pose's.
    if (!m.geometry.boundingBox || m.geometry.morphAttributes.position) return box.setFromBufferAttribute(merged.getAttribute('position') as THREE.BufferAttribute);
    box.union(m.geometry.boundingBox);
  }
  return box;
}

/**
 * Makes a loaded body (GLTFLoader's scene) one draw: its skinned primitives, one per part material, merged into one
 * SkinnedMesh on their skeleton, with a per-vertex `part` (the index of the vertex's material name in `parts`) and a
 * per-vertex `color` holding the part's source colour; one flat-shaded vertex-colour material. The root is scaled so
 * the bind pose stands `height` m tall.
 */
export function prepareBody(root: THREE.Object3D, height: number = CONFIG.PEOPLE.height): BodyTemplate {
  return finish(prepareBodySteps(root, height));
}

/**
 * The same body as prepareBody (the very same build), but `turn` is awaited inside it: after each part's geometry, after
 * each piece of the merge (each part's indices, each attribute), and between the mesh, the bind and the bounds, so a body is
 * made in several short stretches rather than one.
 */
export async function prepareBodyYielding(root: THREE.Object3D, height: number = CONFIG.PEOPLE.height, turn: Turn): Promise<BodyTemplate> {
  const steps = prepareBodySteps(root, height);
  let r = steps.next();
  while (!r.done) {
    await turn();
    r = steps.next();
  }
  return r.value;
}

/** One part's geometry: the attributes a figure draws with, a `part` and a `color` of its material's colour on every vertex. */
function partGeometry(m: THREE.SkinnedMesh, part: number): THREE.BufferGeometry {
  const mat = m.material as THREE.MeshStandardMaterial;
  const g = new THREE.BufferGeometry();
  for (const name of KEPT) {
    const a = m.geometry.getAttribute(name);
    if (!a) throw new Error(`prepareBody: part ${mat.name} has no ${name}`);
    g.setAttribute(name, a);
  }
  const n = g.getAttribute('position').count;
  g.setIndex(m.geometry.index ?? [...Array(n).keys()]);
  g.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(n).fill(part), 1));
  const c = mat.color ?? new THREE.Color(1, 1, 1);
  const color = new Float32Array(3 * n);
  color.set([c.r, c.g, c.b]);
  // Repeated by doubling, each copy a native move: a loop over every vertex is slow to run the first time.
  for (let filled = 3; filled < color.length; filled *= 2) color.copyWithin(filled, 0, Math.min(filled, color.length - filled));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

/**
 * The parts' geometries as one, the same as three's mergeGeometries(parts, false) for parts built as partGeometry builds
 * them (all indexed, the same attributes, no morph targets), but stopping after each part's indices and after each
 * attribute: mergeGeometries pushes every index into a plain array, which is most of a body's build. Null if the
 * attributes would not merge.
 */
export function* mergeParts(parts: readonly THREE.BufferGeometry[]): Steps<THREE.BufferGeometry | null> {
  const merged = new THREE.BufferGeometry();
  let total = 0;
  for (const g of parts) total += g.index!.count;
  const index = new Uint32Array(total);
  let at = 0, vertices = 0, wide = false;
  for (const g of parts) {
    const src = g.index!.array;
    for (let j = 0; j < src.length; j++) {
      const v = src[j] + vertices;
      if (v >= 65535) wide = true; // as three's setIndex decides: 65535 itself is the restart index
      index[at++] = v;
    }
    vertices += g.getAttribute('position').count;
    yield;
  }
  merged.setIndex(wide ? new THREE.BufferAttribute(index, 1) : new THREE.BufferAttribute(Uint16Array.from(index), 1));
  for (const name of Object.keys(parts[0].attributes)) {
    const attribute = mergeAttributes(parts.map((g) => g.getAttribute(name) as THREE.BufferAttribute));
    if (!attribute) return null;
    merged.setAttribute(name, attribute);
    yield;
  }
  return merged;
}

function* prepareBodySteps(root: THREE.Object3D, height: number): Steps<BodyTemplate> {
  root.updateMatrixWorld(true);
  const prims = skinnedMeshes(root);
  if (prims.length === 0) throw new Error('prepareBody: the body has no skinned mesh');
  const first = prims[0];
  yield; // the first part's geometry is a stretch of its own: the code it runs is cold
  const parts: string[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  for (const m of prims) {
    // GLTFLoader puts a mesh's primitives side by side on one skeleton, so they share one space.
    if (m.skeleton !== first.skeleton || m.parent !== first.parent) throw new Error('prepareBody: the parts are not on one skeleton');
    const name = (m.material as THREE.MeshStandardMaterial).name;
    let part = parts.indexOf(name);
    if (part < 0) part = parts.push(name) - 1;
    geometries.push(partGeometry(m, part));
    yield;
  }
  const merged = yield* mergeParts(geometries);
  if (!merged) throw new Error('prepareBody: the parts would not merge');

  const mesh = new THREE.SkinnedMesh(merged, figureMaterial());
  mesh.name = 'figure';
  yield;
  first.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
  const parent = first.parent!;
  for (const m of prims) m.removeFromParent();
  parent.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  yield;

  // The bind pose's height in the root's own space; its scale then makes it `height` m.
  const toRoot = root.matrixWorld.clone().invert().multiply(first.matrixWorld);
  const box = bindBounds(prims, merged).applyMatrix4(toRoot);
  root.scale.setScalar(height / (box.max.y - box.min.y));
  root.updateMatrixWorld(true);
  return { root, mesh, parts };
}

/**
 * A figure's culling sphere, in metres from its feet: centred `y` up, `radius` round. A skinned mesh otherwise fits
 * one to the first pose it is drawn in and keeps it, so a figure that later lay down (Death ends a body's length
 * forward) could vanish at the edge of the screen. This one holds every pose of every clip (tests/render/characterFiles).
 */
export const FIGURE_BOUNDS = { y: 0.9, radius: 2.2 } as const;

/**
 * Where a sitter rests, in metres from their feet: `height` up and `behind` back. Measured on the SitDown clip's held
 * last frame, the seat of every body's trousers (tests/render/characterFiles); the fire's log seats are built to it.
 */
export const SEAT = { height: 0.22, behind: 0.22 } as const;

/**
 * One person: a copy of the template with its own bones, sharing every geometry attribute and the material with it,
 * except a new per-vertex `color` that paints each part the colour of its role (PART_ROLE). It culls by
 * FIGURE_BOUNDS. Free it with disposePerson, never by disposing its geometry, which would free the shared buffers.
 */
export function makePerson(t: BodyTemplate, p: Palette): THREE.Object3D {
  const root = cloneSkinned(t.root);
  const [mesh] = skinnedMeshes(root);
  const src = t.mesh.geometry;
  const geo = new THREE.BufferGeometry();
  geo.setIndex(src.index);
  for (const [name, a] of Object.entries(src.attributes)) if (name !== 'color') geo.setAttribute(name, a);
  if (src.boundingBox) geo.boundingBox = src.boundingBox.clone();
  if (src.boundingSphere) geo.boundingSphere = src.boundingSphere.clone();

  // THREE.Color takes sRGB hex into the linear working space vertex colours are in.
  const tints = t.parts.map((name) => {
    const role = roleOf(name);
    if (role === 'keep') return null;
    return new THREE.Color(role === 'features' ? FEATURE_COLOUR : p[role]);
  });
  const part = src.getAttribute('part');
  const source = src.getAttribute('color');
  const color = new Float32Array(3 * part.count);
  for (let v = 0; v < part.count; v++) {
    const c = tints[part.getX(v)];
    if (c) color.set([c.r, c.g, c.b], 3 * v);
    else color.set([source.getX(v), source.getY(v), source.getZ(v)], 3 * v);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  mesh.geometry = geo;

  // FIGURE_BOUNDS in the mesh's own space, which the culling sphere is kept in: the root's own space is the figure's
  // metres scaled by root.scale.
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const scale = root.scale.x * toRoot.getMaxScaleOnAxis();
  const centre = new THREE.Vector3(0, FIGURE_BOUNDS.y / root.scale.x, 0).applyMatrix4(toRoot.invert());
  mesh.boundingSphere = new THREE.Sphere(centre, FIGURE_BOUNDS.radius / scale);
  return root;
}

/**
 * Frees what one person (makePerson) holds on the GPU of its own: its `color` buffer, its geometry and its bones'
 * texture. Every other attribute, the index and the material are the template's, shared by everyone of that body, so
 * the geometry lets go of them first: the renderer frees all a geometry still holds when it is disposed.
 */
export function disposePerson(person: THREE.Object3D): void {
  for (const mesh of skinnedMeshes(person)) {
    const geo = mesh.geometry;
    for (const name of Object.keys(geo.attributes)) if (name !== 'color') geo.deleteAttribute(name);
    geo.setIndex(null);
    geo.dispose();
    mesh.skeleton.dispose();
  }
}

/** A figure's rotation.y for a facing `yaw` (the player's convention: yaw 0 faces −z). The model faces +z. */
export function figureYaw(yaw: number): number {
  return Math.PI - yaw;
}

export interface CharacterKit {
  bodies: ReadonlyMap<BodyId, BodyTemplate>;
  /** Only the motions whose clips exist: every pack clip CLIP_NAMES names, and the code clips built so far. */
  clips: ReadonlyMap<Motion, THREE.AnimationClip>;
}

/** Hands the browser a turn: resolves after the next frame (or a short while, where frames are held back). */
export type YieldNow = () => Promise<void>;

/** The browser's yield: the next animation frame, or 50 ms on if none comes (a hidden tab), or the next task without frames. */
export const yieldToBrowser: YieldNow = () =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    const timer = setTimeout(resolve, 50);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });

/** How long a body or a code clip may run between two turns, in ms: a frame is 16.7, so a stretch well inside it costs nothing visible. */
export const SLICE_MS = 8;

/**
 * A turn for the stops inside a build: it hands the browser a turn (`yieldNow`) only once `sliceMs` have gone by since
 * the last, or since it was made, and otherwise returns at once. The build stops at every twentieth of its work or so,
 * but a frame is waited for only when a slice has really run long: a fast machine takes none and a slow one many.
 */
export function paced(yieldNow: YieldNow, sliceMs: number = SLICE_MS, now: () => number = () => performance.now()): Turn {
  let last = now();
  return async () => {
    if (now() - last < sliceMs) return;
    await yieldNow();
    last = now();
  };
}

/** One motion's clip, or null: a pack clip it names (`byName`), or the code clip built over the pack's Walk and Idle. */
function motionClip(name: string, byName: ReadonlyMap<string, THREE.AnimationClip>): THREE.AnimationClip | null {
  if (!name.startsWith(CODE_PREFIX)) return byName.get(name) ?? null;
  const walk = byName.get(CLIP_NAMES.walk), idle = byName.get(CLIP_NAMES.idle);
  return walk && idle ? codeClip(name.slice(CODE_PREFIX.length) as CodeClipName, { walk, idle }) : null;
}

/** Each motion's clip, from the pack's clips (anims.glb) and render/clips; a motion with no clip yet is left out. */
export function motionClips(pack: readonly THREE.AnimationClip[]): Map<Motion, THREE.AnimationClip> {
  const byName = new Map(pack.map((c) => [c.name, c]));
  const out = new Map<Motion, THREE.AnimationClip>();
  for (const [motion, name] of Object.entries(CLIP_NAMES) as [Motion, string][]) {
    const clip = motionClip(name, byName);
    if (clip) out.set(motion, clip);
  }
  return out;
}

/**
 * The same clips as motionClips, one task at a time: `yieldNow` is awaited before each code clip, and inside it once a
 * slice has run `sliceMs` (paced, at the stops render/clips makes every twentieth of the clip or so).
 */
export async function motionClipsYielding(
  pack: readonly THREE.AnimationClip[], yieldNow: YieldNow, sliceMs: number = SLICE_MS,
): Promise<Map<Motion, THREE.AnimationClip>> {
  const byName = new Map(pack.map((c) => [c.name, c]));
  const out = new Map<Motion, THREE.AnimationClip>();
  for (const [motion, name] of Object.entries(CLIP_NAMES) as [Motion, string][]) {
    if (!name.startsWith(CODE_PREFIX)) {
      const clip = byName.get(name);
      if (clip) out.set(motion, clip);
      continue;
    }
    await yieldNow();
    const walk = byName.get(CLIP_NAMES.walk), idle = byName.get(CLIP_NAMES.idle);
    if (walk && idle) out.set(motion, await codeClipYielding(name.slice(CODE_PREFIX.length) as CodeClipName, { walk, idle }, paced(yieldNow, sliceMs)));
  }
  return out;
}

/**
 * Makes the kit from what was loaded: a template from each body's scene, and the clips. The same kit as doing it all at
 * once, but `yieldNow` is awaited before each body and each code clip, and inside them once a slice has run `sliceMs`,
 * so no one task holds the page for long.
 */
export async function buildKit(
  bodies: readonly BodyId[], scenes: readonly THREE.Object3D[], pack: readonly THREE.AnimationClip[], yieldNow: YieldNow,
  sliceMs: number = SLICE_MS,
): Promise<CharacterKit> {
  const templates = new Map<BodyId, BodyTemplate>();
  for (let i = 0; i < bodies.length; i++) {
    await yieldNow();
    templates.set(bodies[i], await prepareBodyYielding(scenes[i], undefined, paced(yieldNow, sliceMs)));
  }
  return { bodies: templates, clips: await motionClipsYielding(pack, yieldNow, sliceMs) };
}

/**
 * Loads `bodies` and the clips from `baseUrl` (ending in `/`): `<BodyId>.glb` each and `anims.glb`. The title waits on
 * this, so the downloads run at once but the parses take turns: each GLB is parsed in a task of its own, after
 * `yieldNow`, rather than all seventeen piling up in a few long ones. Then it hands the browser a turn between the
 * pieces of work that follow (buildKit).
 */
export async function loadCharacters(baseUrl: string, bodies: readonly BodyId[], yieldNow: YieldNow = yieldToBrowser): Promise<CharacterKit> {
  const files = new THREE.FileLoader().setResponseType('arraybuffer');
  const bytes = await Promise.all(['anims', ...bodies].map((name) => files.loadAsync(`${baseUrl}${name}.glb`) as Promise<ArrayBuffer>));
  const gltf = new GLTFLoader();
  const parsed: GLTF[] = [];
  for (const data of bytes) {
    await yieldNow();
    parsed.push(await gltf.parseAsync(data, baseUrl));
  }
  const [anims, ...loaded] = parsed;
  return buildKit(bodies, loaded.map((g) => g.scene), anims.animations, yieldNow);
}
