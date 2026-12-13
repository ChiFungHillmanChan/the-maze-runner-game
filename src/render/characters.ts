import * as THREE from 'three';
import { mergeAttributes, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CONFIG } from '../config';
import { handPose } from './figure/hands';
import type { BodyId, Palette } from '../people/bodies';
import { codeClip, finish, type CodeClipName, type Steps } from './clips';

// The people's figures: the packed bodies (public/characters, scripts/pack-characters.mjs) made into one skinned draw
// each, tinted per person by vertex colour, and the clips they move with. The bodies and clips are built here at bake
// time (npm run bake:kit, scripts/bakeKit.ts); the page loads what that wrote (render/kitLoad).

/**
 * What a figure can be doing. Every animation goes through CLIP_NAMES. The last seven are work at something that stands
 * in the base; hands hold the tool of the job while working, and are empty otherwise (render/held puts the tool in the
 * right fist): tend (hands at the ground, weeding a row or bent over someone lying), gather (picking a thing up and
 * holding it), bench (hands on a surface at the bottom of the chest), pound (a headed tool struck down in both hands),
 * scan (looking round), ring (pulling a bell rope that hangs in front) and chart (writing on a wall board).
 */
export type Motion =
  | 'idle' | 'walk' | 'jog' | 'crouchWalk' | 'talk' | 'chop' | 'dig' | 'sit' | 'lie' | 'hurt' | 'pickUp'
  | 'tend' | 'gather' | 'bench' | 'pound' | 'scan' | 'ring' | 'chart';

/**
 * The one clip-name map: each motion's clip in anims.glb, or `code:<name>` for one built in code (render/clips). The
 * pack has no lying or hurt clips as such: Death ends lying, RecieveHit (the pack's spelling) is a flinch. Its Walk_Carry
 * and Run_Carry play for nothing: a thing carried hangs in the fist through the walk and the run (R40, render/held).
 */
export const CLIP_NAMES: Record<Motion, string> = {
  idle: 'Idle',
  walk: 'Walk',
  jog: 'Run',
  crouchWalk: 'code:crouchWalk',
  talk: 'code:talk',
  chop: 'code:chop',
  dig: 'code:dig',
  sit: 'SitDown',
  lie: 'Death',
  hurt: 'RecieveHit',
  pickUp: 'PickUp',
  tend: 'code:tend',
  gather: 'code:gather',
  bench: 'code:bench',
  pound: 'code:pound',
  scan: 'code:scan',
  ring: 'code:ring',
  chart: 'code:chart',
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
  Leather: 'keep',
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

/** A part's role: PART_ROLE's, or keep for a name not there. */
export function roleOf(part: string): PartRole {
  return Object.hasOwn(PART_ROLE, part) ? PART_ROLE[part] : 'keep';
}

/** A body ready to copy: one skinned mesh under `root`, its vertices marked with their part (an index into `parts`). */
export interface BodyTemplate {
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  /** The source part materials' names, in the order the `part` attribute indexes them. */
  parts: readonly string[];
}

/**
 * Width, height and depth of the head, then the scale of the hands. The original bind scale (grow) preserves
 * the reach of the legs and where a sitter meets a seat. Fit the upper body to each outfit below.
 */
export const PROPORTIONS = { head: 0.396, crown: 0.48, depth: 0.43, fist: 0.72, grow: 1.143 } as const;

/** Bones and target offsets, measured once on the unposed rig when the person is built. */
export interface ProportionBones {
  readonly hands: ReturnType<typeof handPose>;
  readonly head: THREE.Bone;
  readonly fists: readonly THREE.Bone[];
  readonly spine: { abdomen: THREE.Bone; torso: THREE.Bone; waist: number; chest: number } | null;
}

/** The Fist bones' names, as the option-4 mockup lists them: three's loader keeps the dot in some and drops it from others. */
const FIST_BONES: readonly string[] = ['FistL', 'FistR', 'Fist.L', 'Fist.R'];
/** The right one's, of those: the hand that holds a tool (render/held). */
const RIGHT_FIST: readonly string[] = ['FistR', 'Fist.R'];

/** The right Fist bone of a person's proportion bones (proportionBones), or null for none: found once, when the figure is made. */
export function rightFist(b: ProportionBones | null): THREE.Bone | null {
  return b?.fists.find((f) => RIGHT_FIST.includes(f.name)) ?? null;
}

/**
 * The bones of `person` the proportions scale: its Head bone and every Fist bone (FIST_BONES). Found once, when the
 * person is made, so a frame looks nothing up. Null for a body with no Head bone.
 */
export function proportionBones(person: THREE.Object3D): ProportionBones | null {
  const bones = person.getObjectsByProperty('isBone', true) as THREE.Bone[];
  const head = bones.find((b) => b.name === 'Head');
  if (!head) return null;
  const abdomen = bones.find((b) => b.name === 'Abdomen'), torso = bones.find((b) => b.name === 'Torso');
  // Redistribute the height lost from the previous uniform 0.68 head to the spine. In bind space, the head
  // pivot is 2.167 up and the sole 0.018 below zero. Taller hats need a longer correction. In the kit clips
  // the two spinal joints turn but their translations are constant. Keep the pelvis and foot targets fixed.
  const bindHeight = CONFIG.PEOPLE.height * PROPORTIONS.grow / person.scale.x;
  const rise = (0.68 - PROPORTIONS.crown) * (bindHeight - 2.185);
  const spine = abdomen && torso ? {
    abdomen, torso, waist: abdomen.position.y + 0.42 * rise, chest: torso.position.y + 0.58 * rise,
  } : null;
  return { head, fists: bones.filter((b) => FIST_BONES.includes(b.name)), spine, hands: handPose(bones) };
}

/**
 * Sets the proportions on one person's bones: the head PROPORTIONS.head, each fist PROPORTIONS.fist. Absolute, so
 * twice is once. It runs after every mixer step of that figure, since a step may write the bones' scale (ruling F6),
 * and makes nothing: it runs every frame.
 */
export function applyProportions(b: ProportionBones): void {
  b.head.scale.set(PROPORTIONS.head, PROPORTIONS.crown, PROPORTIONS.depth);
  if (b.spine) {
    b.spine.abdomen.position.y = b.spine.waist;
    b.spine.torso.position.y = b.spine.chest;
  }
  for (let i = 0; i < b.fists.length; i++) b.fists[i].scale.setScalar(PROPORTIONS.fist);
}

/**
 * Metres from the feet to the middle of the face (the Face part's posed box), proportions on: standing idle, and held
 * on SitDown. Each is in centimetres, within a centimetre of the measured mean of the bodies (tests/render/proportions),
 * and chosen so that every body is within 8 cm of it. Means with the fitted heads are 1.570 and 1.370 m.
 */
export const EYE_LINE: { readonly stand: number; readonly sit: number } = { stand: 1.57, sit: 1.37 };

/** A body's one material: smooth-shaded, coloured by its vertices. Each body has its own; the kit (render/kitFile) makes it so too. */
export function figureMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false });
}

function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/** The attributes a figure draws with; anything else a primitive carries is dropped. */
const KEPT = ['position', 'normal', 'skinIndex', 'skinWeight'] as const;

/** How near two of a part's vertices are, in every value, to be welded: three's mergeVertices's own default. */
const WELD_TOLERANCE = 1e-4;

/**
 * One part welded smooth (ruling F5), as the option-4 mockup's smoothGeo: its position, skinIndex and skinWeight
 * welded by three's mergeVertices with the normal dropped, so the vertices its flat triangles share at one place on one
 * bone become one, and the normals recomputed, each the area-weighted mean of its triangles'. The attributes come back
 * in KEPT order; anything else `g` carries is dropped, and `g` itself is not changed. Parts are welded apart, so the
 * edge where one meets another keeps its crease.
 */
export function weldPart(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = new THREE.BufferGeometry();
  for (const name of KEPT) if (name !== 'normal') flat.setAttribute(name, g.getAttribute(name));
  flat.setIndex(g.index);
  const welded = mergeVertices(flat, WELD_TOLERANCE);
  welded.computeVertexNormals();
  const out = new THREE.BufferGeometry();
  for (const name of KEPT) out.setAttribute(name, welded.getAttribute(name));
  out.setIndex(welded.index);
  return out;
}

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
 * Makes a loaded body (GLTFLoader's scene) one draw: its skinned primitives, one per part material, each welded smooth
 * (weldPart) and merged into one SkinnedMesh on their skeleton, with a per-vertex `part` (the index of the vertex's
 * material name in `parts`) and a per-vertex `color` holding the part's source colour; one smooth-shaded vertex-colour
 * material. The root is scaled so the bind pose stands `height` m tall: by default PROPORTIONS.grow times the people's
 * height, the grow baked into the kit.
 */
export function prepareBody(root: THREE.Object3D, height: number = CONFIG.PEOPLE.height * PROPORTIONS.grow): BodyTemplate {
  return finish(prepareBodySteps(root, height));
}

/**
 * One part's geometry: the attributes a figure draws with, welded (weldPart), then a `part` and a `color` of its
 * material's colour on every welded vertex.
 */
function partGeometry(m: THREE.SkinnedMesh, part: number): THREE.BufferGeometry {
  const mat = m.material as THREE.MeshStandardMaterial;
  const source = new THREE.BufferGeometry();
  for (const name of KEPT) {
    const a = m.geometry.getAttribute(name);
    if (!a) throw new Error(`prepareBody: part ${mat.name} has no ${name}`);
    source.setAttribute(name, a);
  }
  source.setIndex(m.geometry.index ?? [...Array(source.getAttribute('position').count).keys()]);
  const g = weldPart(source);
  const n = g.getAttribute('position').count;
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
 * Measured again on the grown bodies (stage 4 Task 3). `height` is the old 0.22 grown by PROPORTIONS.grow, not the mean
 * of the sixteen (0.255), which would sink Worker_Female 3.2 cm into the log, past the 3 cm the test allows. `behind`
 * is 1 cm short of the mean of the sixteen seats' middles (0.255), so the log sits under the lowest point of every seat:
 * the Casual2 and Casual3 seats are lowest 7 cm ahead of the log's axis, past the front of its flat top, and at 0.255
 * they floated 1.8 cm off the log's sloping face (stage 4 Task 11). At 0.245 every seat rests within 1.2 cm of the
 * yard's octagonal log (render/base/yard addSeats), measured square to its faces, none sinks more than 0.7 cm, and the
 * calves stay 3.5 cm clear of its front; on render/base's narrower log the most is 1.4 cm.
 */
export const SEAT = { height: 0.251, behind: 0.245 } as const;

/**
 * A figure's mesh space against its root's: `toRoot`, the matrix from the one to the other, and `metres`, the metres in
 * one mesh unit (the root's own space is the figure's metres scaled by root.scale). The root's matrices are brought up
 * to date first. makePerson's culling sphere and the body material's cloth (render/figure/bodyMaterial) both measure by it.
 */
export function meshSpace(root: THREE.Object3D, mesh: THREE.Object3D): { toRoot: THREE.Matrix4; metres: number } {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  return { toRoot, metres: root.scale.x * toRoot.getMaxScaleOnAxis() };
}

/**
 * One person: a copy of the template with its own bones, sharing every geometry attribute and the material with it,
 * except a new per-vertex `color` that paints each part the colour of its role (PART_ROLE). It culls by
 * FIGURE_BOUNDS. Free it with disposePerson, never by disposing its geometry, which would free the shared buffers.
 * Dressed (render/figure/bodyMaterial's dressPerson), it wears a body material of its own instead of the template's,
 * which disposeBodyMaterial frees.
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
  const { toRoot, metres } = meshSpace(root, mesh);
  const centre = new THREE.Vector3(0, FIGURE_BOUNDS.y / root.scale.x, 0).applyMatrix4(toRoot.invert());
  mesh.boundingSphere = new THREE.Sphere(centre, FIGURE_BOUNDS.radius / metres);
  return root;
}

/**
 * Frees what one person (makePerson) holds on the GPU of its own: its `color` buffer, its geometry and its bones'
 * texture. Every other attribute and the index are the template's, shared by everyone of that body, so the geometry
 * lets go of them first: the renderer frees all a geometry still holds when it is disposed. The material is not freed
 * here: an undressed person wears the template's, and a dressed one its own body material, which
 * render/figure/bodyMaterial's disposeBodyMaterial frees.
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

/** One motion's clip, or null: a pack clip it names (`byName`), or the code clip built over the pack's Walk, Idle and PickUp. */
function motionClip(name: string, byName: ReadonlyMap<string, THREE.AnimationClip>): THREE.AnimationClip | null {
  if (!name.startsWith(CODE_PREFIX)) return byName.get(name) ?? null;
  const walk = byName.get(CLIP_NAMES.walk), idle = byName.get(CLIP_NAMES.idle), pickUp = byName.get(CLIP_NAMES.pickUp);
  return walk && idle ? codeClip(name.slice(CODE_PREFIX.length) as CodeClipName, { walk, idle, pickUp }) : null;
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
