import * as THREE from 'three';

// The new people's skeletons (public/humans, tools/people/make_people.py) and the one retarget that moves them all.
// Every body keeps the old pack's 23 joints, but its rest is normalised to translation only: each bone sits at its rest
// place with no turn and no scale. A clip retargeted here then holds, for each joint, the world turn the source bone
// makes off its own rest, so one clip fits every body, whatever its height and build: every body's rest points each
// bone the way the pack's bind pose does (within 3 degrees, Task 2), so the pack's directions stand for all of them.
// The pelvis alone moves by position, in hip heights, and applyHip gives it the body's own. This runs once, at load or
// bake time, so it allocates freely.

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
 * The joint each bone leads to: its rest direction is from its head to that joint's head. A bone not here points along
 * its own axis (local +Y, along the bone, as Blender's bones do): the root, Body, the head, the fists, the feet and the
 * knee pole targets. The same table tests/people/humanFile measures every body's rest against the pack's by.
 */
const LEADS: Readonly<Record<string, string>> = {
  Hips: 'Abdomen', Abdomen: 'Torso', Torso: 'Neck', Neck: 'Head',
  ShoulderL: 'UpperArmL', UpperArmL: 'LowerArmL', LowerArmL: 'FistL',
  ShoulderR: 'UpperArmR', UpperArmR: 'LowerArmR', LowerArmR: 'FistR',
  UpperLegL: 'LowerLegL', LowerLegL: 'FootL', UpperLegR: 'LowerLegR', LowerLegR: 'FootR',
};

/** The most keys a second a retargeted clip keeps: a source with more is resampled to this. */
const KEY_RATE = 30;

/** One of our bodies, normalised: its bones by joint name, and its hip height (Body's rest world y, metres). */
export interface HumanRig {
  readonly root: THREE.Object3D;
  readonly bones: ReadonlyMap<string, THREE.Bone>;
  readonly hipHeight: number;
}

/** A source's bones' rest and how they line up with ours; made by sourceRig, read by retargetClip. */
export interface SourceRig {
  readonly root: THREE.Object3D;
  /** Each of our mapped joints: the rest world rotation of the source bone it maps to (its bind, where skinned). */
  readonly worldRest: ReadonlyMap<string, THREE.Quaternion>;
  /**
   * Each of our mapped joints: the shortest-arc rotation from the pack's rest direction of that joint to the source's
   * rest direction of its mapped bone. Identity for the pack itself.
   */
  readonly align: ReadonlyMap<string, THREE.Quaternion>;
  /** The source pelvis' (map.Body's) rest world y, in the source's own units. */
  readonly hipHeight: number;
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
 * Makes a loaded body's rest translation only. Every bone under `root` turns to identity with unit scale, its
 * position its rest world offset from its parent, so it stays where it was; the rest is the bones' own (node) rest,
 * which for our bodies is their bind (Task 2). Each skeleton the meshes use then has its inverse bind matrices rebuilt
 * from those rest places, and each mesh is bound to it again, keeping its bind matrix, so the rest mesh is unchanged.
 * The body's 23 joints must hang as PARENT has them (the feet from the lower legs), or it throws.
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

  return { root, bones, hipHeight: bones.get('Body')!.getWorldPosition(new THREE.Vector3()).y };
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

/** A joint's rest direction on a rig (through `map`): to the joint it leads to (LEADS), or along its own axis. */
function restDirection(rest: (name: string) => THREE.Matrix4, map: JointMap, joint: string): THREE.Vector3 {
  const at = rest(map[joint]);
  const lead = LEADS[joint];
  if (lead !== undefined && map[lead] !== undefined && map[lead] !== map[joint]) {
    const to = new THREE.Vector3().setFromMatrixPosition(rest(map[lead])).sub(new THREE.Vector3().setFromMatrixPosition(at));
    if (to.lengthSq() > 1e-12) return to.normalize();
  }
  return new THREE.Vector3(0, 1, 0).transformDirection(at);
}

/**
 * A source rig, ready for retargetClip: `root` is its loaded scene, `map` our joints to its bones, and `packRoot` a
 * loaded pack body (Casual_Male's scene), whose bind pose gives the rest directions every body of ours shares. Each
 * mapped joint's align is the shortest arc from the pack's rest direction to the source's, so a source in another rest
 * (an A-pose) still swings each bone from where ours points. Throws on a missing bone or a pack body with no skin.
 */
export function sourceRig(root: THREE.Object3D, map: JointMap, packRoot: THREE.Object3D): SourceRig {
  if (map.Body === undefined) throw new Error('sourceRig: the map names no pelvis (Body)');
  const rest = restPose(root, 'sourceRig', false);
  const packRest = restPose(packRoot, 'sourceRig (pack)', true);
  const packMap: JointMap = Object.fromEntries(HUMAN_JOINTS.map((j) => [j, j]));
  const worldRest = new Map<string, THREE.Quaternion>();
  const align = new Map<string, THREE.Quaternion>();
  for (const joint of Object.keys(map)) {
    if (!HUMAN_JOINTS.includes(joint)) throw new Error(`sourceRig: ${joint} is not one of our joints`);
    const q = new THREE.Quaternion();
    rest(map[joint]).decompose(new THREE.Vector3(), q, new THREE.Vector3());
    worldRest.set(joint, q.normalize()); // a bind matrix is float32: its rotation is a hair off unit
    align.set(joint, new THREE.Quaternion().setFromUnitVectors(restDirection(packRest, packMap, joint), restDirection(rest, map, joint)));
  }
  const hipHeight = new THREE.Vector3().setFromMatrixPosition(rest(map.Body)).y;
  if (!(hipHeight > 0)) throw new Error(`sourceRig: the pelvis ${map.Body} rests at y ${hipHeight}`);
  return { root, worldRest, align, hipHeight };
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
 * `clip`, played on the source rig, as a clip for every body of ours. At each sample (sampleTimes), each mapped
 * joint's world rotation is the source bone's world turn off its rest, then the align: W(t)·W_rest⁻¹·align. Its local
 * is its parent's world⁻¹·world in our hierarchy (PARENT: the feet hang from the lower legs); a joint with no mapped
 * bone holds identity. The tracks are one quaternion track per mapped joint and one position track, Body.position:
 * the source pelvis' world position in hip heights (÷ src.hipHeight), in Body's parent's frame. No scale tracks, and
 * no other position: each body's bones keep their own lengths. Play it with applyHip after each mixer step.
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
  const values = new Map(joints.map((j) => [j, new Float32Array(4 * n)]));
  const body = new Float32Array(3 * n);

  const mixer = new THREE.AnimationMixer(src.root);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true; // the last key stays the last key, not the first again
  const toRoot = new THREE.Matrix4(), m = new THREE.Matrix4();
  const p = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion();
  const world = new Map(PARENT_FIRST.map((j) => [j, new THREE.Quaternion()]));
  const local = new THREE.Quaternion(), up = new THREE.Quaternion();
  const last = new Map(joints.map((j) => [j, new THREE.Quaternion()]));

  for (let k = 0; k < n; k++) {
    action.reset().play();
    mixer.setTime(times[k]);
    src.root.updateMatrixWorld(true);
    toRoot.copy(src.root.matrixWorld).invert();
    for (const joint of PARENT_FIRST) {
      const parent = PARENT[joint];
      const w = world.get(joint)!;
      if (parent) up.copy(world.get(parent)!); else up.identity();
      const b = source.get(joint);
      if (!b) { w.copy(up); continue; } // no mapped bone: identity local, its parent's world
      m.multiplyMatrices(toRoot, b.matrixWorld).decompose(p, q, s);
      w.multiplyQuaternions(q.normalize(), fromRest.get(joint)!).normalize();
      local.copy(up).invert().multiply(w).normalize();
      // Each key on the same side as the one before, so the track turns the short way.
      const prev = last.get(joint)!;
      if (k > 0 && prev.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      prev.copy(local);
      local.toArray(values.get(joint)!, 4 * k);
    }
    m.multiplyMatrices(toRoot, pelvis.matrixWorld).decompose(p, q, s);
    p.divideScalar(src.hipHeight);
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
 * Gives a body its own hip height: after each mixer step of a retargeted clip, Body.position (in hip heights) is
 * multiplied by rig.hipHeight. Once a step: the mixer writes the position afresh each step, and this scales it.
 * Allocates nothing.
 */
export function applyHip(rig: HumanRig): void {
  rig.bones.get('Body')!.position.multiplyScalar(rig.hipHeight);
}
