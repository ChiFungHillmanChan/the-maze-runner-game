import * as THREE from 'three';

// The new people's skeletons (public/humans, tools/people/make_people.py) and the one retarget that moves them all.
// Every body keeps the old pack's 23 joints, but its rest is normalised to translation only: each bone sits at its rest
// place with no turn and no scale. A clip retargeted here then holds, for each joint, the world turn the source bone
// makes off its own rest, so one clip fits every body, whatever its height and build: every body's rest points each
// bone the way the pack's bind pose does (within 3 degrees, Task 2), so the pack's directions stand for all of them. The
// trunk's three spine joints alone take their swing by where they sit along the trunk, not bone for bone (ruling R30),
// and their twist from the source's bone at the top of each one's span; the shoulders, which hang from the trunk, keep
// their source bones' turns off the source's chest (ruling R31).
// The pelvis alone moves by position, in hip heights, and applyHip gives it the body's own; groundBody then keeps each
// body out of the ground and its feet on it. The rigs and the retarget run once, at load or bake time, so they allocate
// freely; applyHip and groundBody run every frame for every person, and allocate nothing.

/** Our 23 joints, as three's GLTFLoader names them (the dots dropped: Foot.L is FootL). */
export const HUMAN_JOINTS: readonly string[] = [
  'Bone', 'FootL', 'Body', 'Hips', 'Abdomen', 'Torso', 'Neck', 'Head',
  'ShoulderL', 'UpperArmL', 'LowerArmL', 'FistL', 'ShoulderR', 'UpperArmR', 'LowerArmR', 'FistR',
  'UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR', 'PoleTargetL', 'FootR', 'PoleTargetR',
];

/**
 * Each joint's parent in our hierarchy: the pack's, except that each foot hangs from its lower leg (the pack's feet are
 * IK targets under Bone), so a foot lands where its own leg reaches. Bone's parent is the armature, no joint.
 */
const PARENT: Readonly<Record<string, string | null>> = {
  Bone: null, Body: 'Bone', PoleTargetL: 'Bone', PoleTargetR: 'Bone',
  Hips: 'Body', Abdomen: 'Hips', Torso: 'Abdomen', Neck: 'Torso', Head: 'Neck',
  ShoulderL: 'Torso', UpperArmL: 'ShoulderL', LowerArmL: 'UpperArmL', FistL: 'LowerArmL',
  ShoulderR: 'Torso', UpperArmR: 'ShoulderR', LowerArmR: 'UpperArmR', FistR: 'LowerArmR',
  UpperLegL: 'Body', LowerLegL: 'UpperLegL', FootL: 'LowerLegL',
  UpperLegR: 'Body', LowerLegR: 'UpperLegR', FootR: 'LowerLegR',
};

/** HUMAN_JOINTS with every parent before its children. */
const PARENT_FIRST: readonly string[] = (() => {
  const out: string[] = [];
  const visit = (joint: string): void => {
    if (out.includes(joint)) return;
    const parent = PARENT[joint];
    if (parent) visit(parent);
    out.push(joint);
  };
  for (const joint of HUMAN_JOINTS) visit(joint);
  return out;
})();

/**
 * The eight limb joints, each with the joint it leads to: a limb's rest direction is from its head to that joint's head
 * (the same leads tests/people/humanFile measures every body's rest against the pack's by). Only these align on their
 * own (ruling R18); every other joint takes its parent's align (sourceRig).
 */
const LIMB_LEADS: Readonly<Record<string, string>> = {
  UpperArmL: 'LowerArmL', LowerArmL: 'FistL', UpperArmR: 'LowerArmR', LowerArmR: 'FistR',
  UpperLegL: 'LowerLegL', LowerLegL: 'FootL', UpperLegR: 'LowerLegR', LowerLegR: 'FootR',
};

/**
 * The trunk's chain (ruling R30), from the pelvis to the neck: each joint heads the segment to the next. The middle three
 * (Hips, Abdomen, Torso) take a source's turns by where they sit along the chain, not bone for bone (SourceRig.trunk);
 * the joints hanging from them off the chain (the shoulders) keep their turns off the source's chest (ruling R31).
 */
const TRUNK_CHAIN: readonly string[] = ['Body', 'Hips', 'Abdomen', 'Torso', 'Neck'];

/** The most keys a second a retargeted clip keeps: a source with more is resampled to this. */
const KEY_RATE = 30;

/** One leg of a HumanRig, for groundBody: its three bones, and where its foot meets the ground. */
export interface HumanFoot {
  readonly upper: THREE.Bone;
  readonly lower: THREE.Bone;
  readonly foot: THREE.Bone;
  /**
   * The sole's contact points, in the Foot bone's own space: the foot's lowest vertex as it pitches from heel-down to
   * toe-down and rolls to either edge (FOOT_TILTS), so the heel, the ball, the toe and the edges between. Measured once,
   * at rest, from the vertices whose highest weight is this foot.
   */
  readonly contacts: readonly THREE.Vector3[];
  /**
   * The heel's flesh that follows the shin, in the LowerLeg bone's own space: of the vertices whose highest weight is
   * the shin and that lie below the ankle at rest (the back of a shoe's heel, on Bram), the lowest every way the leg
   * can lie (BODY_TILTS). A foot pitched toe-up, as a body lying or getting up has it, rests on them (ruling R20).
   */
  readonly heel: readonly THREE.Vector3[];
}

/** One bone of a HumanRig's body (BODY_BONES), for groundBody: where it meets the ground, lying or fallen. */
export interface HumanContact {
  readonly bone: THREE.Bone;
  /**
   * Its contact points, in the bone's own space: the lowest of its vertices as the bone lies every way (BODY_TILTS),
   * so its back, its front, its sides and between. Measured once, at rest, from the vertices whose highest weight is
   * this bone and those it moves by at least BODY_SHARE of their weight.
   */
  readonly points: readonly THREE.Vector3[];
  /**
   * The furthest of its points from the bone's origin, in its own space (ruling R22): no point is lower than the
   * origin's height less this (times the bone's scale), so groundBody skips a bone whose origin stands well enough clear
   * of the ground without moving a point.
   */
  readonly radius: number;
}

/**
 * One of our bodies, normalised: its bones by joint name, its hip height (Body's rest world y, metres), its two legs
 * (left, then right) and its body's contacts (each of BODY_BONES this body has flesh on, in that order) for groundBody.
 */
export interface HumanRig {
  readonly root: THREE.Object3D;
  readonly bones: ReadonlyMap<string, THREE.Bone>;
  readonly hipHeight: number;
  readonly feet: readonly HumanFoot[];
  readonly body: readonly HumanContact[];
  /** Its pose guard (ruling R26): the joints the frame's steps after the mixer edit, as savePose last kept them. */
  readonly pose: HumanPose;
}

/**
 * The joints the pose guard holds (ruling R26): every joint a step after the mixer edits, and the spine between them.
 * applyHip and groundBody move Body and turn the legs and feet; applyLife turns Bone, the Hips, the shoulders, the Neck
 * and the Head, and scales the Torso, the Neck and the shoulders.
 */
export const POSE_JOINTS: readonly string[] = [
  'Bone', 'Body', 'Hips', 'Abdomen', 'Torso', 'Neck', 'Head', 'ShoulderL', 'ShoulderR',
  'UpperLegL', 'LowerLegL', 'FootL', 'UpperLegR', 'LowerLegR', 'FootR',
];

/** The numbers the guard keeps of each joint: its position (3), quaternion (4) and scale (3). */
const POSE_STRIDE = 10;

/** A rig's pose guard: its POSE_JOINTS bones, in that order, and their locals as savePose last kept them. */
export interface HumanPose {
  readonly bones: readonly THREE.Bone[];
  readonly values: Float64Array;
}

/** One source segment's part in one of our trunk joints (SourceRig.trunk): the joint of ours whose bone heads it, and its weight. */
export interface TrunkShare {
  readonly joint: string;
  readonly weight: number;
}

/**
 * How one of our trunk joints takes a source's turn (SourceRig.trunk): the source segments its swing is blended from,
 * lowest first, each with its weight (ruling R30), and its own rest axis, the unit direction from it to the next joint of
 * the chain at our rest, which its twist is about. Its twist is its top segment's, the last share's (ruling R31).
 */
export interface TrunkJoint {
  readonly shares: readonly TrunkShare[];
  readonly axis: THREE.Vector3;
}

/** A source's bones' rest and how they line up with ours; made by sourceRig, read by retargetClip. */
export interface SourceRig {
  readonly root: THREE.Object3D;
  /** Each of our mapped joints: the rest world rotation of the source bone it maps to (its bind, where skinned). */
  readonly worldRest: ReadonlyMap<string, THREE.Quaternion>;
  /**
   * Each of our mapped joints: what turns the pack's rest pose of it to the source's (ruling R18). A limb joint
   * (LIMB_LEADS) has its own: the shortest arc from the pack's rest direction of it to the source's. Every other joint
   * has its parent's (PARENT: a foot its shin's), so the root, the torso, the neck, the head and the shoulders have
   * none. Identity for the pack itself.
   */
  readonly align: ReadonlyMap<string, THREE.Quaternion>;
  /** The source pelvis' (map.Body's) rest world y, in the source's own units. */
  readonly hipHeight: number;
  /** The source pelvis' rest world x and z, in the source's own units (ruling R19). */
  readonly restPelvis: Readonly<{ x: number; z: number }>;
  /**
   * Where our bodies' pelvis rests across the ground, x and z in hip heights: the pack's bind (packRoot's Body), which
   * every body of ours is built to (Task 2). A retargeted clip sets Body there when the source's pelvis is at its rest.
   */
  readonly ourPelvis: Readonly<{ x: number; z: number }>;
  /**
   * Each of our trunk joints (Hips, Abdomen, Torso) and how it takes the source's turn (rulings R30 and R31). Its swing is
   * blended from the segments of the source's trunk chain (the bones TRUNK_CHAIN maps to, pelvis to neck, each heading
   * the segment to the next, which its world turn carries) that overlap the joint's own segment, at the same shares of
   * each chain's length, measured at each rig's rest, each weighted by how much of the joint's segment it covers. So a
   * source whose spine joints sit elsewhere along its trunk than ours (UAL's chest is its trunk's top third, Bram's
   * Torso its top two thirds) leans our trunk as far as its own leans. Its twist about its own rest axis is the top
   * segment's, so our Torso faces as the source's chest does. Empty when the map lacks a joint of the chain: each trunk
   * joint then takes its own bone's turn, as every other joint does.
   */
  readonly trunk: ReadonlyMap<string, TrunkJoint>;
}

/** Our joint name to the source's bone name. The Body entry names the source's pelvis bone. */
export type JointMap = Readonly<Record<string, string>>;

/** The pack's own bones: each of our joints is the pack bone of the same name, every joint but the knee pole targets. */
export const PACK_MAP: JointMap = Object.freeze(
  Object.fromEntries(HUMAN_JOINTS.filter((j) => !j.startsWith('PoleTarget')).map((j) => [j, j])),
);

function bone(root: THREE.Object3D, name: string, what: string): THREE.Bone {
  const found = root.getObjectByName(name);
  if (!found || !(found as THREE.Bone).isBone) throw new Error(`${what}: no bone ${name}`);
  return found as THREE.Bone;
}

/**
 * The foot's tilts its contact points are measured at, in degrees: pitched from heel-down (-) to toe-down (+), and
 * rolled to either edge. A tilt's lowest vertex is the sole's support point in that direction.
 */
const FOOT_TILTS = { pitch: [-60, -45, -30, -15, 0, 15, 30, 45, 60, 75], roll: [-20, 0, 20] } as const;

/**
 * The bones whose contact points keep a body out of the ground (ruling R20): every joint with flesh but the legs below
 * the knee. Not only the trunk, the head, the shoulders and the upper arms: a body lying face down rests on its thighs
 * too (on Bram, the pack's Death puts them 9 cm under the ground), and one getting up pushes on a hand (UAL's LayToIdle
 * puts his fist 14 cm under it). The shins and the feet are left to the feet's own contact points, heel points and IK:
 * a shin's flesh comes down to the shoe's heel, under a centimetre over the ground as he stands, so it would lift a
 * standing body each time a foot rolls. The root and the knee poles have no flesh. In HUMAN_JOINTS order.
 */
const BODY_BONES: readonly string[] = HUMAN_JOINTS.filter((j) => j !== 'Bone' && !/^(PoleTarget|Foot|LowerLeg)/.test(j));

/**
 * The least share of a vertex's weight that counts it among a body bone's vertices, as well as its highest-weight
 * bone's (ruling R20). A skinned vertex lies between where each of its bones alone would carry it, by their weights, so
 * it is never below the lowest of them: counting a vertex shared by two bones in both keeps their contact points under
 * it, where a bend (the buttocks as the thigh folds, the spine as a roll curls it) pulls it below its main bone's
 * carry. On Bram it takes getUp's worst sink from 2.0 to 1.1 cm. Below 0.3, the vertices a bone barely moves, carried
 * by it alone, go far astray and raise a body that is clear (at 0.15, dieBack's raise grows by 3 cm).
 */
const BODY_SHARE = 0.3;

/**
 * The directions a body bone's contact points are measured at, in its own space: the world's down as the bone lies
 * every way, the 26 of a cube's faces, edges and corners. A body can lie on its back, its front or either side, or be
 * upside down in a roll, so every way counts.
 */
const BODY_TILTS: readonly THREE.Vector3[] = (() => {
  const out: THREE.Vector3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) out.push(new THREE.Vector3(x, y, z).normalize());
  return out;
})();

/** Which of a skinned vertex's bones weighs most (the first, on a tie): its index in the skeleton. */
function mainBone(index: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, weight: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, v: number): number {
  let best = 0;
  for (let c = 1; c < 4; c++) if (weight.getComponent(v, c) > weight.getComponent(v, best)) best = c;
  return index.getComponent(v, best);
}

/**
 * The vertices whose highest weight is `bone`, and any it moves by at least `share` of their weight, from the meshes at
 * rest, in its space. At rest a skinned vertex is its bind matrix times its position, and the bone has no turn, so its
 * space is its rest offset.
 */
function boneVertices(bone: THREE.Bone, meshes: readonly THREE.SkinnedMesh[], share = Infinity): THREE.Vector3[] {
  const toBone = bone.matrixWorld.clone().invert();
  const points: THREE.Vector3[] = [];
  for (const m of meshes) {
    const j = m.skeleton.bones.indexOf(bone);
    if (j < 0) continue;
    const toBoneFromMesh = toBone.clone().multiply(m.bindMatrix);
    const position = m.geometry.getAttribute('position'), index = m.geometry.getAttribute('skinIndex'), weight = m.geometry.getAttribute('skinWeight');
    for (let v = 0; v < position.count; v++) {
      let w = 0;
      for (let c = 0; c < 4; c++) if (index.getComponent(v, c) === j) w += weight.getComponent(v, c);
      if (mainBone(index, weight, v) === j || w >= share) points.push(new THREE.Vector3().fromBufferAttribute(position, v).applyMatrix4(toBoneFromMesh));
    }
  }
  return points;
}

/** Of `points`, the lowest along each of `downs` (the furthest along it): each point once. */
function lowestAlong(points: readonly THREE.Vector3[], downs: readonly THREE.Vector3[]): THREE.Vector3[] {
  const chosen = new Set<THREE.Vector3>();
  for (const down of downs) {
    let best: THREE.Vector3 | null = null, most = -Infinity;
    for (const point of points) {
      const d = point.dot(down);
      if (d > most) [most, best] = [d, point];
    }
    if (best) chosen.add(best);
  }
  return [...chosen];
}

/**
 * A foot's heel points (HumanFoot.heel): of the shin's vertices (boneVertices) below the ankle, the lowest at each of
 * BODY_TILTS. At rest the shin has no turn, so its space's y is the world's, and the ankle is the foot's offset in it.
 */
function heelContacts(lower: THREE.Bone, foot: THREE.Bone, meshes: readonly THREE.SkinnedMesh[]): THREE.Vector3[] {
  const ankle = lower.worldToLocal(foot.getWorldPosition(new THREE.Vector3()));
  return lowestAlong(boneVertices(lower, meshes).filter((p) => p.y < ankle.y), BODY_TILTS);
}

/** A foot's contact points (HumanFoot.contacts): of its vertices (boneVertices), the lowest at each of FOOT_TILTS. */
function footContacts(foot: THREE.Bone, meshes: readonly THREE.SkinnedMesh[]): THREE.Vector3[] {
  const downs: THREE.Vector3[] = [];
  for (const pitch of FOOT_TILTS.pitch) {
    for (const roll of FOOT_TILTS.roll) {
      // The world's down, in the space of a foot pitched and rolled so: forward and down for a toe-down foot.
      const p = THREE.MathUtils.degToRad(pitch), r = THREE.MathUtils.degToRad(roll);
      downs.push(new THREE.Vector3(Math.sin(r), -Math.cos(r) * Math.cos(p), Math.cos(r) * Math.sin(p)));
    }
  }
  return lowestAlong(boneVertices(foot, meshes), downs);
}

/**
 * Makes a loaded body's rest translation only. Every bone under `root` turns to identity with unit scale, its
 * position its rest world offset from its parent, so it stays where it was; the rest is the bones' own (node) rest,
 * which for our bodies is their bind (Task 2). Each skeleton the meshes use then has its inverse bind matrices rebuilt
 * from those rest places, and each mesh is bound to it again, keeping its bind matrix, so the rest mesh is unchanged.
 * Each foot's contact points and heel points are measured from the meshes (footContacts, heelContacts), and so are
 * the body's, each of BODY_BONES that has flesh (ruling R20: of its vertices, BODY_SHARE's, the lowest at each of
 * BODY_TILTS). Last, Body's position is stored in hip heights, as retargeted clips hold it (ruling R15), so a mixer
 * blending a clip with the rest blends one unit: the body stands at its rest once applyHip has run. The body's 23 joints must hang as PARENT has them (the feet from the
 * lower legs), or it throws.
 */
export function normaliseRig(root: THREE.Object3D, meshes: readonly THREE.SkinnedMesh[]): HumanRig {
  const bones = new Map<string, THREE.Bone>();
  for (const joint of HUMAN_JOINTS) {
    const b = bone(root, joint, 'normaliseRig');
    const parent = PARENT[joint];
    if (parent !== null && b.parent?.name !== parent) {
      throw new Error(`normaliseRig: ${joint} hangs from ${b.parent?.name ?? 'nothing'}, not ${parent}`);
    }
    bones.set(joint, b);
  }

  root.updateMatrixWorld(true);
  const all: THREE.Bone[] = [];
  root.traverse((o) => { if ((o as THREE.Bone).isBone) all.push(o as THREE.Bone); }); // parents before children
  const rest = new Map(all.map((b) => [b, b.getWorldPosition(new THREE.Vector3())]));
  for (const b of all) {
    b.quaternion.identity();
    b.scale.set(1, 1, 1);
    b.position.copy(b.parent!.worldToLocal(rest.get(b)!.clone()));
    b.updateWorldMatrix(false, false);
  }
  root.updateMatrixWorld(true);

  const skeletons = new Set(meshes.map((m) => m.skeleton));
  for (const s of skeletons) s.calculateInverses();
  for (const m of meshes) m.bind(m.skeleton, m.bindMatrix);

  const feet = (['L', 'R'] as const).map((side): HumanFoot => {
    const foot = bones.get(`Foot${side}`)!, lower = bones.get(`LowerLeg${side}`)!;
    return { upper: bones.get(`UpperLeg${side}`)!, lower, foot, contacts: footContacts(foot, meshes), heel: heelContacts(lower, foot, meshes) };
  });
  const contacts = BODY_BONES.map((name): HumanContact => {
    const b = bones.get(name)!;
    const points = lowestAlong(boneVertices(b, meshes, BODY_SHARE), BODY_TILTS);
    return { bone: b, points, radius: Math.max(0, ...points.map((p) => p.length())) };
  }).filter((c) => c.points.length > 0); // a bone no vertex follows most (Bram's Body) has no flesh to rest on
  const body = bones.get('Body')!;
  const hipHeight = body.getWorldPosition(new THREE.Vector3()).y;
  body.position.divideScalar(hipHeight);
  root.updateMatrixWorld(true);
  return { root, bones, hipHeight, feet, body: contacts, pose: makePose(bones) };
}

/**
 * A rig's rest, by bone name, as a world matrix in `root`'s own space: a skinned bone's bind (the inverse of its
 * inverse bind matrix; the pack's node rest is not its bind), else the node's own rest. `root` is a loaded scene (or a
 * node of it with no transform of its own relative to the scene), whose bind matrices are in its space.
 */
function restPose(root: THREE.Object3D, what: string, needSkin: boolean): (name: string) => THREE.Matrix4 {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const bind = new Map<THREE.Object3D, THREE.Matrix4>();
  root.traverse((o) => {
    const s = (o as THREE.SkinnedMesh).isSkinnedMesh ? (o as THREE.SkinnedMesh).skeleton : null;
    s?.bones.forEach((b, i) => { if (!bind.has(b)) bind.set(b, s.boneInverses[i].clone().invert()); });
  });
  if (needSkin && bind.size === 0) throw new Error(`${what}: no skinned mesh, so no bind pose`);
  return (name) => {
    const b = bone(root, name, what);
    return bind.get(b)?.clone() ?? toRoot.clone().multiply(b.matrixWorld);
  };
}

/** A bone's rest world position, by name, on a rig's rest pose. */
function restPlace(rest: (name: string) => THREE.Matrix4, name: string): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(rest(name));
}

/**
 * A limb joint's own align (ruling R18): the shortest arc from the pack's rest direction of it, head to lead
 * (LIMB_LEADS), to the source's, between the bones `map` gives. Made from rest places alone, never a bone's own axes, so
 * no rig's choice of frame counts. Null when the source can't give that direction (its lead unmapped, or the same bone,
 * or in the same place): the joint then takes its parent's align, as every other joint does.
 */
function limbAlign(packRest: (name: string) => THREE.Matrix4, rest: (name: string) => THREE.Matrix4, map: JointMap, joint: string): THREE.Quaternion | null {
  const lead = LIMB_LEADS[joint];
  if (lead === undefined || map[joint] === undefined || map[lead] === undefined || map[lead] === map[joint]) return null;
  const theirs = restPlace(rest, map[lead]).sub(restPlace(rest, map[joint]));
  if (theirs.lengthSq() < 1e-12) return null;
  const ours = restPlace(packRest, lead).sub(restPlace(packRest, joint)).normalize();
  return new THREE.Quaternion().setFromUnitVectors(ours, theirs.normalize());
}

/** A chain's running shares of its length, from its segments' lengths: 0, then each segment's far end, the last 1. */
function runningShares(lengths: readonly number[]): number[] {
  const total = lengths.reduce((a, b) => a + b, 0);
  const out = [0];
  for (const l of lengths) out.push(out[out.length - 1] + l / total);
  out[out.length - 1] = 1;
  return out;
}

/**
 * SourceRig.trunk (ruling R30), from each trunk chain's segment lengths at rest, pelvis to neck: the source's `theirs`
 * and ours `ours`, segment i headed by TRUNK_CHAIN[i]. Each of our TRUNK joints covers its segment's span of our chain's
 * length; each source segment whose span of the source's chain overlaps it takes the overlap's part of it. A source
 * segment of no length (two joints mapped to one bone) has none.
 */
function trunkShares(theirs: readonly number[], ours: readonly number[]): Map<string, TrunkShare[]> {
  const a = runningShares(ours), b = runningShares(theirs);
  const out = new Map<string, TrunkShare[]>();
  for (let i = 1; i < TRUNK_CHAIN.length - 1; i++) {
    const shares: TrunkShare[] = [];
    for (let s = 0; s < theirs.length; s++) {
      const weight = (Math.min(a[i + 1], b[s + 1]) - Math.max(a[i], b[s])) / (a[i + 1] - a[i]);
      if (weight > 1e-9) shares.push({ joint: TRUNK_CHAIN[s], weight });
    }
    out.set(TRUNK_CHAIN[i], shares);
  }
  return out;
}

/**
 * A source rig, ready for retargetClip: `root` is its loaded scene, `map` our joints to its bones, `packRoot` a loaded
 * pack body (Casual_Male's scene), whose bind pose is the rest every body of ours shares (Task 2), and `ours` a body of
 * ours, normalised (normaliseRig), whose trunk the clips are fitted to (ruling R30). Each limb joint's align is the
 * shortest arc from the pack's rest direction to the source's, so a source in another rest (an A-pose) still swings each
 * limb from where ours points; every other joint takes its parent's align (ruling R18), so a torso, a shoulder or a foot
 * the source rests otherwise than the pack moves ours by its own turn off its rest alone.
 *
 * The trunk's joints take their swing by their shares of the trunk (SourceRig.trunk), measured on the source's rest and
 * on `ours`, and their twist about their own rest axes, from `ours` too: a body's bones keep their rest offsets (only
 * Body moves by position), so its rest trunk is its bones' positions. Every body of ours is built on MPFB's
 * game_engine rig (tools/people/make_people.py fits our Hips, Abdomen, Torso and Neck to its pelvis, spine_01, spine_02
 * and neck_01), so its spine joints sit at about the same shares of its trunk as Bram's; one whose shares differ much
 * would want clips of its own.
 *
 * Throws on a missing bone, a joint not ours, a pack body with no skin, or a trunk of no length.
 */
export function sourceRig(root: THREE.Object3D, map: JointMap, packRoot: THREE.Object3D, ours: HumanRig): SourceRig {
  if (map.Body === undefined) throw new Error('sourceRig: the map names no pelvis (Body)');
  for (const joint of Object.keys(map)) if (!HUMAN_JOINTS.includes(joint)) throw new Error(`sourceRig: ${joint} is not one of our joints`);
  const rest = restPose(root, 'sourceRig', false);
  const packRest = restPose(packRoot, 'sourceRig (pack)', true);
  // Every joint's align, parents first, mapped or not, so a joint under an unmapped one still takes the chain's.
  const chain = new Map<string, THREE.Quaternion>();
  for (const joint of PARENT_FIRST) {
    const parent = PARENT[joint];
    chain.set(joint, limbAlign(packRest, rest, map, joint) ?? (parent === null ? new THREE.Quaternion() : chain.get(parent)!.clone()));
  }
  const worldRest = new Map<string, THREE.Quaternion>();
  const align = new Map<string, THREE.Quaternion>();
  for (const joint of Object.keys(map)) {
    const q = new THREE.Quaternion();
    rest(map[joint]).decompose(new THREE.Vector3(), q, new THREE.Vector3());
    worldRest.set(joint, q.normalize()); // a bind matrix is float32: its rotation is a hair off unit
    align.set(joint, chain.get(joint)!);
  }
  const pelvis = restPlace(rest, map.Body);
  if (!(pelvis.y > 0)) throw new Error(`sourceRig: the pelvis ${map.Body} rests at y ${pelvis.y}`);
  const packPelvis = restPlace(packRest, 'Body');

  // The trunk (rulings R30 and R31): each chain's segment lengths at rest, the source's between its mapped bones, ours
  // its bones' rest offsets, which point each of our segments along its rest axis. Every segment of ours must have
  // length; the source's may not (two joints on one bone).
  const trunk = new Map<string, TrunkJoint>();
  if (TRUNK_CHAIN.every((j) => map[j] !== undefined)) {
    const theirs = TRUNK_CHAIN.slice(1).map((j, i) => restPlace(rest, map[j]).distanceTo(restPlace(rest, map[TRUNK_CHAIN[i]])));
    const offsets = TRUNK_CHAIN.slice(1).map((j) => {
      const b = ours.bones.get(j);
      if (!b) throw new Error(`sourceRig: our body has no ${j}`);
      return b.position.clone();
    });
    if (!(theirs.reduce((a, b) => a + b, 0) > 0)) throw new Error('sourceRig: the source\'s trunk has no length');
    offsets.forEach((o, i) => { if (!(o.length() > 0)) throw new Error(`sourceRig: our trunk's ${TRUNK_CHAIN[i]} has no length`); });
    for (const [joint, shares] of trunkShares(theirs, offsets.map((o) => o.length()))) {
      trunk.set(joint, { shares, axis: offsets[TRUNK_CHAIN.indexOf(joint)].normalize() });
    }
  }
  return {
    root, worldRest, align, hipHeight: pelvis.y,
    restPelvis: Object.freeze({ x: pelvis.x, z: pelvis.z }),
    ourPelvis: Object.freeze({ x: packPelvis.x / packPelvis.y, z: packPelvis.z / packPelvis.y }),
    trunk,
  };
}

/** The times a clip is sampled at: its keys (every track's), or 30 a second over its length when it has more. */
function sampleTimes(clip: THREE.AnimationClip): number[] {
  const keys = new Set<number>();
  for (const t of clip.tracks) for (const time of t.times) keys.add(time);
  const times = [...keys].sort((a, b) => a - b);
  if (times.length < 2) return times.length ? times : [0];
  const span = times[times.length - 1] - times[0];
  if ((times.length - 1) / span <= KEY_RATE + 1e-3) return times;
  const n = Math.max(1, Math.round(clip.duration * KEY_RATE));
  return Array.from({ length: n + 1 }, (_, k) => Math.fround((k * clip.duration) / n));
}

/**
 * `q`'s twist about the unit `axis`, into `q`: the turn about the axis alone that q = swing·twist leaves, the swing
 * turning about a line square to the axis. Identity where q has none (a half turn about such a line).
 */
function twistAbout(q: THREE.Quaternion, axis: THREE.Vector3): THREE.Quaternion {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const n = Math.hypot(d, q.w);
  return n < 1e-12 ? q.identity() : q.set((axis.x * d) / n, (axis.y * d) / n, (axis.z * d) / n, q.w / n);
}

/**
 * `clip`, played on the source rig, as a clip for every body of ours. At each sample (sampleTimes), each mapped
 * joint's world rotation is the source bone's world turn off its rest, then the align: W(t)·W_rest⁻¹·align. Three
 * kinds of joint differ:
 *   - A trunk joint (SourceRig.trunk): its swing is the blend of the world turns off rest of the source segments it
 *     covers, by their weights (a running slerp: each slerped in by its share of the weight so far), then its align, so
 *     the trunk leans as far as the source's wherever each rig's spine joints sit (ruling R30). (Slerp, not nlerp: on
 *     UAL's Hit_Knockback, whose spine curls hard, Bram's lean came 1.4 degrees off UAL's by slerp, 1.7 by nlerp.) Its
 *     twist is its top segment's (ruling R31): the blend is turned about the joint's rest axis by the twist about it of
 *     the top segment's own turn off the blend, so our Torso faces as the source's chest faces (within 0.9 degrees in
 *     every clip of UAL and the pack), as Hips and Abdomen face as their top segments do. The twist is taken off the
 *     blend, not as each one's world twist about the rest axis: that is undefined for a bone upside down (taken so, the
 *     Torso spins 136 degrees in one key of UAL's Roll), and for a trunk far from upright it takes in the trunk's
 *     heading (taken so, climb's and getUp's chests face 8 degrees off the source's). Where the blend's swing and the
 *     top segment's agree, the two are the same.
 *   - A joint hanging from a trunk joint off the chain (the shoulders): the source bone's turn off the source's bone
 *     for our parent (the chest), on our parent's world (ruling R31), so the shoulders sit on our Torso as the source's
 *     sit on its chest, and the arms hang from where they should. The Neck, the chain's end, keeps its world turn, as
 *     the Head does: its turn off the chest, on our Torso, which leans as the whole trunk does rather than as the chest
 *     does, would put the head elsewhere than the source's, 1.5 to 3.6 degrees off its lean in 14 of UAL's 24 clips.
 *     Its twist sits on our Torso as the source neck's does on its chest all the same, within 0.8 degrees (the pack's
 *     Punch: 2.6), our Torso twisting as the chest does.
 *   - A joint with no mapped bone: identity local, its parent's world.
 * Each joint's local is its parent's world⁻¹·world in our hierarchy (PARENT: the feet hang from the lower legs).
 *
 * The tracks are one quaternion track per mapped joint and one position track, Body.position, in hip heights
 * (÷ src.hipHeight) and in Body's parent's frame (ruling R19): across the ground, the source pelvis' move
 * off its own rest (src.restPelvis) from where ours rests (src.ourPelvis), so a source that rests its pelvis elsewhere
 * than the pack moves ours by its motion alone; up, the source pelvis' height. No scale tracks, and no other position:
 * each body's bones keep their own lengths. Play it with applyHip after each mixer step.
 */
export function retargetClip(clip: THREE.AnimationClip, src: SourceRig, map: JointMap): THREE.AnimationClip {
  if (map.Body === undefined) throw new Error('retargetClip: the map names no pelvis (Body)');
  const times = sampleTimes(clip);
  const n = times.length;
  const joints = HUMAN_JOINTS.filter((j) => map[j] !== undefined);
  const source = new Map(joints.map((j) => [j, bone(src.root, map[j], 'retargetClip')]));
  const pelvis = bone(src.root, map.Body, 'retargetClip');
  /** W_rest⁻¹·align, per mapped joint. */
  const fromRest = new Map(joints.map((j) => {
    const r = src.worldRest.get(j), a = src.align.get(j);
    if (!r || !a) throw new Error(`retargetClip: the source rig has no rest for ${j}`);
    return [j, r.clone().invert().multiply(a).normalize()];
  }));
  /** W_rest⁻¹ alone, per mapped joint: a trunk segment's world turn off its rest is W(t)·W_rest⁻¹ (ruling R30). */
  const unrest = new Map(joints.map((j) => [j, src.worldRest.get(j)!.clone().invert()]));
  for (const [joint, { shares }] of src.trunk) {
    if (shares.length === 0) throw new Error(`retargetClip: ${joint} takes no source segment's turn`);
    for (const share of shares) if (!source.has(share.joint)) throw new Error(`retargetClip: ${joint} takes ${share.joint}'s turn, which the map has no bone for`);
  }
  const values = new Map(joints.map((j) => [j, new Float32Array(4 * n)]));
  const body = new Float32Array(3 * n);

  const mixer = new THREE.AnimationMixer(src.root);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true; // the last key stays the last key, not the first again
  const toRoot = new THREE.Matrix4(), m = new THREE.Matrix4();
  const p = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion();
  const world = new Map(PARENT_FIRST.map((j) => [j, new THREE.Quaternion()]));
  /** Each mapped bone's world rotation at the sample, in the source root's space. */
  const turned = new Map(joints.map((j) => [j, new THREE.Quaternion()]));
  const local = new THREE.Quaternion(), up = new THREE.Quaternion(), off = new THREE.Quaternion(), rel = new THREE.Quaternion();
  const last = new Map(joints.map((j) => [j, new THREE.Quaternion()]));

  for (let k = 0; k < n; k++) {
    action.reset().play();
    mixer.setTime(times[k]);
    src.root.updateMatrixWorld(true);
    toRoot.copy(src.root.matrixWorld).invert();
    for (const [joint, b] of source) {
      m.multiplyMatrices(toRoot, b.matrixWorld).decompose(p, q, s);
      turned.get(joint)!.copy(q).normalize();
    }
    for (const joint of PARENT_FIRST) {
      const parent = PARENT[joint];
      const w = world.get(joint)!;
      if (parent) up.copy(world.get(parent)!); else up.identity();
      if (!source.has(joint)) { w.copy(up); continue; } // no mapped bone: identity local, its parent's world
      const trunk = src.trunk.get(joint);
      if (trunk) {
        // A trunk joint (ruling R30): the source segments' world turns off rest, blended by weight, then its align. A
        // running weighted mean: each segment slerped in by its share of the weight so far.
        const { shares } = trunk, align = src.align.get(joint)!;
        let sum = 0;
        for (let i = 0; i < shares.length; i++) {
          off.multiplyQuaternions(turned.get(shares[i].joint)!, unrest.get(shares[i].joint)!).normalize();
          sum += shares[i].weight;
          if (i === 0) w.copy(off); else w.slerp(off, shares[i].weight / sum);
        }
        w.normalize().multiply(align).normalize();
        // Its twist (ruling R31): the top segment's world turn off rest, then the align, is the blend times rel; the
        // blend takes rel's twist about the joint's rest axis.
        const top = shares[shares.length - 1].joint;
        off.multiplyQuaternions(turned.get(top)!, unrest.get(top)!).multiply(align).normalize();
        w.multiply(twistAbout(rel.copy(w).invert().multiply(off), trunk.axis)).normalize();
      } else if (parent !== null && src.trunk.has(parent) && !TRUNK_CHAIN.includes(joint)) {
        // A joint hanging from the trunk off its chain, a shoulder (ruling R31): its source bone's world turn off the
        // source's bone for our parent (each off rest, then its align), on our parent's world.
        off.multiplyQuaternions(turned.get(parent)!, fromRest.get(parent)!).invert();
        w.multiplyQuaternions(turned.get(joint)!, fromRest.get(joint)!).premultiply(off).premultiply(up).normalize();
      } else w.multiplyQuaternions(turned.get(joint)!, fromRest.get(joint)!).normalize();
      local.copy(up).invert().multiply(w).normalize();
      // Each key on the same side as the one before, so the track turns the short way.
      const prev = last.get(joint)!;
      if (k > 0 && prev.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      prev.copy(local);
      local.toArray(values.get(joint)!, 4 * k);
    }
    m.multiplyMatrices(toRoot, pelvis.matrixWorld).decompose(p, q, s);
    p.set(
      (p.x - src.restPelvis.x) / src.hipHeight + src.ourPelvis.x,
      p.y / src.hipHeight,
      (p.z - src.restPelvis.z) / src.hipHeight + src.ourPelvis.z,
    );
    const parent = PARENT.Body!;
    p.applyQuaternion(up.copy(world.get(parent)!).invert());
    p.toArray(body, 3 * k);
  }
  mixer.stopAllAction(); // puts the source rig back as it was
  mixer.uncacheRoot(src.root);

  const tracks: THREE.KeyframeTrack[] = joints.map((j) => new THREE.QuaternionKeyframeTrack(`${j}.quaternion`, times, values.get(j)!));
  tracks.push(new THREE.VectorKeyframeTrack('Body.position', times, body));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/**
 * Gives a body its own hip height: Body.position, which the retargeted clips and the normalised rest both hold in hip
 * heights (ruling R15), is multiplied by rig.hipHeight.
 *
 * A body's frame is, in this order and exactly once each (rulings R24 and R26): restorePose, the mixer update,
 * savePose, applyHip, applyLife (life.ts, for a body with life on), then groundBody (skipped for a body the game places
 * in the air: ruling R21). Grounding comes last because life's sway turns the body, which moves the feet.
 *
 * Three's mixer writes a value only when it differs from its own last result (PropertyMixer.apply): on an update of no
 * time, or for a joint a clip holds still (sit's Body.position, cheer's Hips), it writes nothing, and the joint would
 * keep last frame's edits for applyHip, applyLife and groundBody to make again on top. So restorePose first puts back
 * the clean pose savePose kept after the last update: a write the mixer skips then leaves exactly its own last result,
 * which is this update's. So Body.position is always this frame's mixer output, in hip heights, when applyHip scales
 * it; applyHip scales it, groundBody's raise (ruling R20) and plant (ruling R16) move it, and none of it leaks into the
 * next frame. A second call of any step in one frame would apply it twice.
 *
 * Start or stop a clip on the body (its first clipAction().play(), or its stop()) only between restorePose and the
 * update, never anywhere else in the frame. The mixer keeps the value Body has when the clip is first bound as the rest
 * it blends with, and there it is the clean pose, in hip heights. A stop puts the joints only that clip drove back to
 * their bound values, but after savePose the guard still holds the clip's pose: the next restorePose writes it back,
 * nothing drives those joints any more, and they freeze in it.
 *
 * After any pose set outside the frame's update (mixer.setTime, say), call savePose before applyHip, so the guard keeps
 * that pose and not the last update's (as src/dev/humanExhibit.ts freezeHuman does). Allocates nothing.
 */
export function applyHip(rig: HumanRig): void {
  rig.bones.get('Body')!.position.multiplyScalar(rig.hipHeight);
}

/** Keeps each guarded joint's position, quaternion and scale in the pose's values. */
function keepPose(pose: HumanPose): void {
  const v = pose.values;
  for (let i = 0, o = 0; i < pose.bones.length; i++, o += POSE_STRIDE) {
    const b = pose.bones[i], p = b.position, q = b.quaternion, s = b.scale;
    v[o] = p.x; v[o + 1] = p.y; v[o + 2] = p.z;
    v[o + 3] = q.x; v[o + 4] = q.y; v[o + 5] = q.z; v[o + 6] = q.w;
    v[o + 7] = s.x; v[o + 8] = s.y; v[o + 9] = s.z;
  }
}

/**
 * A rig's pose guard (HumanRig.pose, ruling R26): the POSE_JOINTS of `bones`, and room for their locals, keeping them
 * as they stand now, so a restorePose before any savePose puts back what they hold. Run once per rig, at its making.
 */
export function makePose(bones: ReadonlyMap<string, THREE.Bone>): HumanPose {
  const pose: HumanPose = {
    bones: POSE_JOINTS.map((joint) => {
      const b = bones.get(joint);
      if (!b) throw new Error(`makePose: no bone ${joint}`);
      return b;
    }),
    values: new Float64Array(POSE_JOINTS.length * POSE_STRIDE), // doubles: the mixer's own results, kept exactly
  };
  keepPose(pose);
  return pose;
}

/**
 * The frame's clean pose, kept (ruling R26): run it right after the mixer update, before applyHip, so it keeps the
 * mixer's output for restorePose to put back before the next update. Allocates nothing.
 */
export function savePose(rig: HumanRig): void {
  keepPose(rig.pose);
}

/**
 * Puts back the pose savePose last kept (ruling R26): run it right before the mixer update, so a value the mixer does
 * not write (it writes only what changed) is its own last result, not last frame's edits of it. A quaternion is written
 * only where it differs, since each write also sets the bone's Euler rotation. Allocates nothing.
 */
export function restorePose(rig: HumanRig): void {
  const pose = rig.pose, v = pose.values;
  for (let i = 0, o = 0; i < pose.bones.length; i++, o += POSE_STRIDE) {
    const b = pose.bones[i], q = b.quaternion;
    b.position.set(v[o], v[o + 1], v[o + 2]);
    if (q.x !== v[o + 3] || q.y !== v[o + 4] || q.z !== v[o + 5] || q.w !== v[o + 6]) q.set(v[o + 3], v[o + 4], v[o + 5], v[o + 6]);
    b.scale.set(v[o + 7], v[o + 8], v[o + 9]);
  }
}

// groundBody's scratch, made once: it runs every frame for every person, so it makes nothing.
const _toRoot = new THREE.Matrix4();
const _hip = new THREE.Vector3(), _knee = new THREE.Vector3(), _ankle = new THREE.Vector3(), _target = new THREE.Vector3();
const _up = new THREE.Vector3(), _toHip = new THREE.Vector3(), _toAnkle = new THREE.Vector3(), _axis = new THREE.Vector3();
const _point = new THREE.Vector3(), _arm = new THREE.Vector3(), _along = new THREE.Vector3(), _across = new THREE.Vector3();
const _spin = new THREE.Vector3();
const _position = new THREE.Vector3(), _scale = new THREE.Vector3();
const _upper = new THREE.Quaternion(), _lower = new THREE.Quaternion(), _foot = new THREE.Quaternion();
const _parent = new THREE.Quaternion(), _turn = new THREE.Quaternion();
/** The y row of root⁻¹·a bone's matrixWorld (yRow): a point p of the bone's is at y = row·(p, 1) in the root's space. */
const _row = new Float64Array(4);

/**
 * The most groundBody's plant moves Body, in the root's units (metres): down, a body both of whose feet float (ruling
 * R16); up or down, a body standing clear of the ground, onto its lower foot ('plant' alone: ruling R29).
 */
const PLANT_MAX = 0.06;

/**
 * How groundBody plants a body after its raise (motions.ts GroundMode, less 'off', which skips groundBody):
 *   - 'plant' (ruling R29): a body standing clear of the ground is moved up or down, at most PLANT_MAX, onto its lower
 *     foot; one near the ground is settled, as 'settle' does.
 *   - 'settle' (ruling R32): the plant before R29, whatever the body's room: a body both of whose feet float is lowered
 *     by the lower foot's height, at most PLANT_MAX and never into the ground; nothing is raised. For the hurt motions
 *     that fall or rise, whose room jumps as a hand or a knee leaves the ground: 'plant' would switch to its raise there,
 *     a pop of 5 to 6 cm in one key (getUp, dieForward). The standing flinch, hurt, plants (ruling R33).
 *   - 'lift': no plant, for a body whose feet leave the ground.
 */
export type PlantMode = 'plant' | 'settle' | 'lift';
/** How near a leg may come to straight, or folded shut, in metres of hip-to-ankle reach, before the IK gives up. */
const REACH_MARGIN = 1e-5;
/** How many times a foot out of reach is pitched, each time about its then lowest contact point. */
const PITCH_TRIES = 3;

/**
 * Test-only: how many body contact points groundBody's body pass has moved into the root's space since load, in [0]
 * (ruling R22). It costs one add for each bone the pass does not skip, none per point.
 */
export const GROUND_BODY_POINTS = new Float64Array(1);

/**
 * The y row of _toRoot·`world` (a bone's matrixWorld) into _row (ruling R22): a point p in the bone's space is at
 * y = _row[0]·p.x + _row[1]·p.y + _row[2]·p.z + _row[3] in the root's space, so a point costs three multiply-adds, not
 * two applyMatrix4s. Both matrices are affine (the bones' are composed, the root's inverse is of a composed one), so
 * there is no w to divide by; with the root at identity the sums are bit for bit applyMatrix4's.
 */
function yRow(world: THREE.Matrix4): void {
  const t = _toRoot.elements, w = world.elements;
  _row[0] = t[1] * w[0] + t[5] * w[1] + t[9] * w[2] + t[13] * w[3];
  _row[1] = t[1] * w[4] + t[5] * w[5] + t[9] * w[6] + t[13] * w[7];
  _row[2] = t[1] * w[8] + t[5] * w[9] + t[9] * w[10] + t[13] * w[11];
  _row[3] = t[1] * w[12] + t[5] * w[13] + t[9] * w[14] + t[13] * w[15];
}

/** The lowest of `points` (in a bone's space), as y in the root's space by _row (yRow first): Infinity for none. */
function lowestOnRow(points: readonly THREE.Vector3[]): number {
  const a = _row[0], b = _row[1], c = _row[2], d = _row[3];
  let low = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const y = a * p.x + b * p.y + c * p.z + d;
    if (y < low) low = y;
  }
  return low;
}

/**
 * The lowest of a foot's contact points, as y in the root's space (_toRoot): Infinity for a foot with none. Its world
 * matrix must be up to date: groundBody brings every bone's up to date once, and each pass that moves one updates it.
 */
function lowestContact(f: HumanFoot): number {
  yRow(f.foot.matrixWorld);
  return lowestOnRow(f.contacts);
}

/** The lowest of a foot's heel points (HumanFoot.heel), as y in the root's space: Infinity for a foot with none. */
function lowestHeel(f: HumanFoot): number {
  yRow(f.lower.matrixWorld);
  return lowestOnRow(f.heel);
}

/** The world position of a foot's lowest contact point, into _point. */
function lowestPoint(f: HumanFoot): void {
  yRow(f.foot.matrixWorld);
  const a = _row[0], b = _row[1], c = _row[2], d = _row[3];
  let low = Infinity, at = 0;
  for (let i = 0; i < f.contacts.length; i++) {
    const p = f.contacts[i];
    const y = a * p.x + b * p.y + c * p.z + d;
    if (y < low) {
      low = y;
      at = i;
    }
  }
  _point.copy(f.contacts[at]).applyMatrix4(f.foot.matrixWorld);
}

/**
 * A foot the leg can't lift (out of reach): pitched about the ankle, on its own side-to-side axis, until its lowest
 * contact point meets the ground, trying again about the next lowest up to PITCH_TRIES times.
 */
function pitchFoot(f: HumanFoot): void {
  for (let tries = 0; tries < PITCH_TRIES; tries++) {
    if (!(lowestContact(f) < 0)) return;
    lowestPoint(f);
    // In the root's space: the ankle, the point's arm from it, and the axis (the foot's own x, side to side).
    _ankle.setFromMatrixPosition(f.foot.matrixWorld).applyMatrix4(_toRoot);
    _arm.copy(_point).applyMatrix4(_toRoot).sub(_ankle);
    _axis.setFromMatrixColumn(f.foot.matrixWorld, 0).transformDirection(_toRoot);
    // The arm turned by t about the axis: along + across·cos t + (axis × across)·sin t. Its y meets -ankle.y.
    _along.copy(_axis).multiplyScalar(_axis.dot(_arm));
    _across.copy(_arm).sub(_along);
    const a = _across.y, b = _spin.crossVectors(_axis, _across).y, want = -_ankle.y - _along.y;
    const r = Math.hypot(a, b);
    if (r < 1e-9) return;
    const phase = Math.atan2(b, a), spread = Math.acos(THREE.MathUtils.clamp(want / r, -1, 1));
    const t1 = THREE.MathUtils.euclideanModulo(phase + spread + Math.PI, 2 * Math.PI) - Math.PI;
    const t2 = THREE.MathUtils.euclideanModulo(phase - spread + Math.PI, 2 * Math.PI) - Math.PI;
    const turn = Math.abs(t1) < Math.abs(t2) ? t1 : t2;
    // The same turn in the world: about the foot's x there, at the ankle, which the foot's own origin is.
    _axis.setFromMatrixColumn(f.foot.matrixWorld, 0).normalize();
    f.foot.matrixWorld.decompose(_position, _foot, _scale);
    _foot.premultiply(_turn.setFromAxisAngle(_axis, turn));
    f.lower.matrixWorld.decompose(_position, _lower, _scale);
    f.foot.quaternion.copy(_lower.invert().multiply(_foot));
    f.foot.updateWorldMatrix(false, false);
  }
}

/**
 * One leg of groundBody's lift pass: a foot whose lowest contact point or heel point is below the ground is raised by
 * the deficit, by a two-bone IK; one out of reach is pitched instead (pitchFoot), by its contact points alone.
 */
function groundFoot(f: HumanFoot, root: THREE.Object3D): void {
  const low = Math.min(lowestContact(f), lowestHeel(f));
  if (!(low < 0)) return; // on or above the ground, or no contact points: untouched
  // The leg's matrices are up to date (groundBody). The ankle's target: raised by the deficit, in the root's up.
  _hip.setFromMatrixPosition(f.upper.matrixWorld);
  _knee.setFromMatrixPosition(f.lower.matrixWorld);
  _ankle.setFromMatrixPosition(f.foot.matrixWorld);
  _up.setFromMatrixColumn(root.matrixWorld, 1);
  _target.copy(_ankle).addScaledVector(_up, -low);
  const thigh = _hip.distanceTo(_knee), shin = _knee.distanceTo(_ankle), reach = _target.distanceTo(_hip);
  if (reach >= thigh + shin - REACH_MARGIN || reach <= Math.abs(thigh - shin) + REACH_MARGIN) {
    pitchFoot(f);
    return;
  }
  f.foot.matrixWorld.decompose(_position, _foot, _scale); // its world turn, kept
  f.lower.matrixWorld.decompose(_position, _lower, _scale);
  f.upper.matrixWorld.decompose(_position, _upper, _scale);

  // The knee bends about its own hinge, in the plane it bends in now, to the angle that reach needs.
  _toHip.subVectors(_hip, _knee);
  _toAnkle.subVectors(_ankle, _knee);
  const now = _toAnkle.angleTo(_toHip);
  const want = Math.acos(THREE.MathUtils.clamp((thigh * thigh + shin * shin - reach * reach) / (2 * thigh * shin), -1, 1));
  _axis.crossVectors(_toAnkle, _toHip); // turning the shin about this brings it toward the thigh: the knee bends more
  if (_axis.lengthSq() < 1e-12 * thigh * thigh * shin * shin) _axis.setFromMatrixColumn(f.lower.matrixWorld, 0); // straight: the knee's own x
  _axis.normalize();
  _turn.setFromAxisAngle(_axis, now - want);
  _lower.premultiply(_turn);
  _toAnkle.applyQuaternion(_turn).add(_knee); // the ankle, the knee bent

  // Then the whole leg swings at the hip, the least turn that puts the ankle on the target.
  _toAnkle.sub(_hip).normalize();
  _toHip.subVectors(_target, _hip).normalize();
  _turn.setFromUnitVectors(_toAnkle, _toHip);
  _upper.premultiply(_turn);
  _lower.premultiply(_turn);

  // Back to locals: the thigh under Body, the shin under the thigh, the foot under the shin at its old world turn.
  f.upper.parent!.matrixWorld.decompose(_position, _parent, _scale);
  f.upper.quaternion.copy(_parent.invert().multiply(_upper));
  f.lower.quaternion.copy(_parent.copy(_upper).invert().multiply(_lower));
  f.foot.quaternion.copy(_parent.copy(_lower).invert().multiply(_foot));
  f.upper.updateWorldMatrix(false, true);
}

/**
 * The first pass of groundBody (ruling R20): if the lowest of the body's contact points (HumanRig.body) is below the
 * ground, Body is raised along the root's up by that much, so it meets the ground; the whole body below Body is brought
 * up to date.
 *
 * Its cost (ruling R22): a bone whose origin stands at least PLANT_MAX plus its radius (HumanContact.radius, as the
 * bone's y row scales it) above the ground has every point at least PLANT_MAX up, so it is skipped without moving one;
 * a body standing skips them all. Only the y row of each bone's matrix is made (yRow).
 *
 * Returns the body's room above the ground after it: 0 if it was raised; else the lowest contact point's height where
 * that is under PLANT_MAX, or, where it is not, some height of PLANT_MAX or more (Infinity for a body with no contact
 * points, or all skipped). That is all plantBody reads of it: whether the body stands clear (PLANT_MAX or more), and
 * else how far it may be lowered; it never moves Body by more than PLANT_MAX.
 */
function raiseBody(rig: HumanRig, body: THREE.Bone): number {
  let low = Infinity;
  for (let i = 0; i < rig.body.length; i++) {
    const c = rig.body[i];
    yRow(c.bone.matrixWorld);
    const stretch = Math.sqrt(_row[0] * _row[0] + _row[1] * _row[1] + _row[2] * _row[2]); // a unit of the bone's, in y
    if (_row[3] - c.radius * stretch >= PLANT_MAX) continue; // every point PLANT_MAX up or more
    GROUND_BODY_POINTS[0] += c.points.length;
    const y = lowestOnRow(c.points);
    if (y < low) low = y;
  }
  if (!(low < 0)) return low; // on or above the ground, or no contact points: untouched
  _up.setFromMatrixColumn(rig.root.matrixWorld, 1);
  _target.setFromMatrixPosition(body.matrixWorld).addScaledVector(_up, -low);
  body.position.copy(body.parent!.worldToLocal(_target));
  body.updateWorldMatrix(false, true);
  return 0;
}

/**
 * The plant of groundBody (rulings R16, R29 and R32). `room` is the body's own room above the ground (raiseBody).
 *
 * With `stand` ('plant'), a body standing clear of the ground (`room` PLANT_MAX or more) is stood on its lower foot
 * (ruling R29): Body moves along the root's up by minus the lowest of both feet's contact points and heel points, so
 * that point meets the ground, by at most PLANT_MAX either way (down, never past `room`). So a clip's legs keep the bend
 * they were made with: Bram's longer rest knee bend and lower hip joints leave his soles a centimetre or two under the
 * ground at the source's pelvis height (in UAL's standing idles), which the lift pass's IK would close by bending his
 * knees 6 to 9 degrees more; raised instead, he stands as tall as the clip has him.
 *
 * Any other body (near the ground: lying, kneeling, or just raised by raiseBody), and every body without `stand`
 * ('settle'), is settled as before R29 (ruling R16): if every foot's lowest contact point is above the ground, Body is
 * lowered by the least of them, at most PLANT_MAX and by no more than `room`, so the plant never puts a body lying on
 * the ground back into it.
 *
 * Whatever is left under the ground (a foot more than PLANT_MAX under it, or a body near the ground) is the lift pass's
 * to mend, by its IK. The whole body below Body is brought up to date. Allocates nothing.
 */
function plantBody(rig: HumanRig, room: number, stand: boolean): void {
  let move: number;
  if (stand && room >= PLANT_MAX) {
    let low = Infinity;
    for (let i = 0; i < rig.feet.length; i++) low = Math.min(low, lowestContact(rig.feet[i]), lowestHeel(rig.feet[i]));
    if (!(low < Infinity)) return; // no contact points at all
    move = THREE.MathUtils.clamp(-low, -Math.min(PLANT_MAX, room), PLANT_MAX);
  } else {
    let low = Infinity;
    for (let i = 0; i < rig.feet.length; i++) {
      const y = lowestContact(rig.feet[i]);
      if (!(y > 0)) return; // a foot on or below the ground: nothing to plant, the lift pass sees to it
      if (y < low) low = y;
    }
    if (!(low < Infinity)) return; // no contact points at all
    const drop = Math.min(low, PLANT_MAX, room);
    if (!(drop > 0)) return; // the body lies on the ground: the feet float, as a body lying has them
    move = -drop;
  }
  if (move === 0) return; // the lower foot already on the ground
  const body = rig.bones.get('Body')!;
  _up.setFromMatrixColumn(rig.root.matrixWorld, 1);
  _target.setFromMatrixPosition(body.matrixWorld).addScaledVector(_up, move);
  body.position.copy(body.parent!.worldToLocal(_target));
  body.updateWorldMatrix(false, true);
}

/**
 * Keeps a body out of the ground and its feet on it (rulings R13, R16 and R20): run it each frame last, after applyHip
 * and applyLife, as applyHip's contract says (ruling R24), unless the motion's ground mode is 'off' (motions.ts, ruling
 * R21). The ground is the root's y = 0. The body is measured by its contact points (HumanRig.body), and each foot by its lowest contact point
 * (HumanFoot.contacts) and heel point (HumanFoot.heel).
 *
 * First, always, a body any of whose flesh but the shins and feet is below the ground (lying, fallen, rolling,
 * kneeling) is raised by the deficit, so it lies on the ground, not in it (raiseBody). Then the body is planted as
 * `plant` says (PlantMode, plantBody): with 'plant' (the motions on their feet, hurt's flinch among them: ruling R33),
 * one standing clear of the ground is moved up or down, at most PLANT_MAX, until its lower foot meets it (ruling R29);
 * with 'plant' or 'settle' (the falls and rises: ruling R32), one whose feet both float, and with 'plant' only near the
 * ground, is lowered by the lower foot's height, at most PLANT_MAX and never into the ground; 'lift' plants nothing. Then, always,
 * each foot still below the ground, by its contact points or its heel points (HumanFoot.heel), is lifted by that much
 * with a two-bone IK on its thigh and shin: the knee bends about its own hinge, the leg swings at the hip, and the foot
 * keeps its world turn, so it rises whole. A leg that can't reach (near straight) pitches its foot about the ankle
 * instead, until its lowest point meets the ground. A foot on or above the ground is left as it is. The IK is the
 * fallback: for the 'lift' and 'settle' motions, a body near the ground, and a foot more than PLANT_MAX under it.
 *
 * It brings the root's world matrix, and every bone's from Body down, up to date once, at the start, from the frame's
 * locals (the mixer's, applyHip's and applyLife's), and each pass that moves a bone brings what it moved up to date, so
 * every pass reads matrixWorld as it stands (ruling R22). Allocates nothing.
 */
export function groundBody(rig: HumanRig, plant: PlantMode): void {
  const body = rig.bones.get('Body')!;
  body.updateWorldMatrix(true, true); // its parents up to the root and past, and every bone below it
  _toRoot.copy(rig.root.matrixWorld).invert();
  const room = raiseBody(rig, body);
  if (plant !== 'lift') plantBody(rig, room, plant === 'plant');
  for (let i = 0; i < rig.feet.length; i++) groundFoot(rig.feet[i], rig.root);
}
