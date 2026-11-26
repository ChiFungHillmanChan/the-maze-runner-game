import * as THREE from 'three';

// Clips the pack lacks, built in code from its own: keyframe tracks on the bones as GLTFLoader names them. Bones are
// found by case-insensitive parts of their names, read from the tracks, never by full names: the loader sanitises
// them (the pack's UpperArm.L is UpperArmL).

export type CodeClipName = 'crouchWalk' | 'talk' | 'chop' | 'dig';

/** The rig's own clips a code clip is built from. */
export interface RigClips {
  walk: THREE.AnimationClip;
  idle: THREE.AnimationClip;
}

/** crouchWalk: the pelvis this share lower than in Walk at every key. */
const CROUCH_DROP = 0.35;
/** crouchWalk: the torso pitched this far forward. */
const CROUCH_PITCH = THREE.MathUtils.degToRad(20);
/**
 * The pelvis, tried in order: the pack's Body (the parent of its Hips, which is the foot of the spine, and of both
 * legs), or a Hips that is the pelvis itself, as in most rigs.
 */
const PELVIS_PARTS = ['body', 'hips'];
/** A leg is bent to its foot only if Walk's foot keeps to the shin's line, its length varying by less than this share. */
const SHIN_SLACK = 0.05;

/** talk: seconds it lasts, and keys a second. */
const TALK_SECONDS = 3;
const TALK_RATE = 30;

/**
 * talk's gestures, each a turn in a bone's own space (axis, then degrees as a function of the loop's phase 0..1, every
 * one ending where it starts). On the pack's rig a turn about a head's +x nods it forward; about these arm axes a
 * forearm or upper arm swings forward on its own side (measured on the rig: tests/render/clips). Head: three nods,
 * each a little deeper toward the middle, with a slow tilt. Right hand: the forearm up in front, beating twice; the
 * left: a smaller lift, out of step.
 */
const TALK_GESTURES: readonly { part: string; side?: 'l' | 'r'; axis: [number, number, number]; degrees: (phase: number) => number }[] = [
  { part: 'head', axis: [1, 0, 0], degrees: (p) => (8 + 4 * Math.sin(Math.PI * p) ** 2) * (1 - Math.cos(6 * Math.PI * p)) / 2 },
  { part: 'head', axis: [0, 0, 1], degrees: (p) => 3 * Math.sin(2 * Math.PI * p) },
  { part: 'lowerarm', side: 'r', axis: [1, 0, 0.59], degrees: (p) => 55 + 12 * Math.sin(4 * Math.PI * p) },
  { part: 'upperarm', side: 'r', axis: [1, 0, 1.42], degrees: (p) => 14 + 5 * Math.sin(2 * Math.PI * p) },
  { part: 'lowerarm', side: 'l', axis: [1, 0, -0.625], degrees: (p) => 25 + 10 * Math.sin(2 * Math.PI * p + Math.PI) },
  { part: 'upperarm', side: 'l', axis: [1, 0, -1.7], degrees: (p) => 6 + 3 * Math.sin(2 * Math.PI * p + Math.PI) },
];

/** A clip built in code, or null while it is still to come: chop and dig in Task 10b. */
export function codeClip(name: CodeClipName, rig: RigClips): THREE.AnimationClip | null {
  switch (name) {
    case 'crouchWalk':
      return crouchWalk(rig.walk);
    case 'talk':
      return talk(rig.idle);
    default:
      return null;
  }
}

type Track = THREE.KeyframeTrack;

/** A clip's tracks by bone (case-insensitive name) and property. */
class Tracks {
  private readonly byBone = new Map<string, Map<string, Track>>();
  readonly bones: string[] = [];

  constructor(clip: THREE.AnimationClip) {
    for (const t of clip.tracks) {
      const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
      if (!this.byBone.has(nodeName)) {
        this.byBone.set(nodeName, new Map());
        this.bones.push(nodeName);
      }
      this.byBone.get(nodeName)!.set(propertyName, t);
    }
  }

  get(bone: string | undefined, property: 'position' | 'quaternion'): Track | undefined {
    return bone === undefined ? undefined : this.byBone.get(bone)?.get(property);
  }

  /** The first bone whose name holds `part` and whose remainder (a side, say) is `rest`, if given. */
  find(part: string, rest?: string): string | undefined {
    return this.bones.find((b) => {
      const n = b.toLowerCase();
      return n.includes(part) && (rest === undefined || n.replace(part, '') === rest);
    });
  }
}

/** Samples `track` at time `t` into `out` (a Vector3 or a Quaternion), interpolating as the track does. */
type Sampler = <T extends THREE.Vector3 | THREE.Quaternion>(t: number, out: T) => T;

function sampler(track: Track): Sampler {
  // three sets createInterpolant on each track by its interpolation; its typings leave it out.
  const interpolant = (track as Track & { createInterpolant(): THREE.Interpolant }).createInterpolant();
  return (t, out) => out.fromArray(interpolant.evaluate(t)) as typeof out;
}

/**
 * Talk: every Idle track, stretched to TALK_SECONDS so it loops as Idle does, with TALK_GESTURES turned in on top of
 * the head's and arms' rotations: nods and hand gestures over Idle's breathing. A rig without those bones talks as it
 * idles.
 */
function talk(idle: THREE.AnimationClip): THREE.AnimationClip {
  const src = new Tracks(idle);
  const keys = TALK_SECONDS * TALK_RATE;
  const times = Array.from({ length: keys + 1 }, (_, k) => (k / keys) * TALK_SECONDS);
  // Each gesturing bone's turns, by its name.
  const turns = new Map<string, { axis: THREE.Vector3; degrees: (phase: number) => number }[]>();
  for (const g of TALK_GESTURES) {
    const bone = src.find(g.part, g.side);
    if (bone === undefined || !src.get(bone, 'quaternion')) continue;
    if (!turns.has(bone)) turns.set(bone, []);
    turns.get(bone)!.push({ axis: new THREE.Vector3(...g.axis).normalize(), degrees: g.degrees });
  }
  const q = new THREE.Quaternion(), turn = new THREE.Quaternion();
  const tracks = idle.tracks.map((track) => {
    const interpolant = (track as Track & { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    const gestures = propertyName === 'quaternion' ? turns.get(nodeName) : undefined;
    const values: number[] = [];
    for (const t of times) {
      const phase = t / TALK_SECONDS;
      const v = interpolant.evaluate(phase * idle.duration);
      if (!gestures) {
        values.push(...v);
        continue;
      }
      q.fromArray(v);
      for (const g of gestures) q.multiply(turn.setFromAxisAngle(g.axis, THREE.MathUtils.degToRad(g.degrees(phase))));
      values.push(q.x, q.y, q.z, q.w);
    }
    const Kind = track.constructor as new (name: string, times: number[], values: number[]) => Track;
    return new Kind(track.name, times, values);
  });
  return new THREE.AnimationClip('talk', TALK_SECONDS, tracks);
}

/**
 * Walk crouched: every Walk track, with the pelvis CROUCH_DROP lower, the torso pitched CROUCH_PITCH forward and the
 * knees bent further to reach the feet. The pack's feet are bones beside the pelvis, under the rig's root (the
 * targets its legs were posed to reach), so they stay where Walk puts them and each leg is bent by two-bone IK, in
 * the plane its knee bends in at that key. The same keys at the same times as Walk: it loops as Walk does.
 */
function crouchWalk(walk: THREE.AnimationClip): THREE.AnimationClip {
  const src = new Tracks(walk);
  const replaced = new Map<Track, Track>();

  const pelvis = PELVIS_PARTS.map((p) => src.find(p)).find((b) => src.get(b, 'position'));
  const pelvisPos = src.get(pelvis, 'position');
  if (pelvisPos) {
    const values = Array.from(pelvisPos.values);
    for (let i = 1; i < values.length; i += 3) values[i] *= 1 - CROUCH_DROP;
    replaced.set(pelvisPos, new THREE.VectorKeyframeTrack(pelvisPos.name, Array.from(pelvisPos.times), values));
  }

  const torsoRot = src.get(src.find('torso'), 'quaternion');
  if (torsoRot) {
    const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), CROUCH_PITCH);
    const q = new THREE.Quaternion();
    const values = Float32Array.from(torsoRot.values);
    for (let i = 0; i < values.length; i += 4) q.fromArray(values, i).premultiply(pitch).toArray(values, i);
    replaced.set(torsoRot, new THREE.QuaternionKeyframeTrack(torsoRot.name, Array.from(torsoRot.times), Array.from(values)));
  }

  const pelvisRot = src.get(pelvis, 'quaternion');
  const uppers = pelvisPos ? src.bones.filter((b) => b.toLowerCase().includes('upperleg')) : [];
  for (const upper of uppers) {
    const side = upper.toLowerCase().replace('upperleg', ''); // 'l' or 'r'
    const bent = bendLeg(src, pelvisPos!, pelvisRot, upper, src.find('lowerleg', side), src.find('foot', side));
    if (bent) for (const [from, to] of bent) replaced.set(from, to);
  }

  const tracks = walk.tracks.map((t) => replaced.get(t) ?? t.clone());
  return new THREE.AnimationClip('crouchWalk', walk.duration, tracks);
}

/**
 * New rotation tracks for one leg's upper and lower bones, at the upper bone's keys: the hip lowered with the pelvis,
 * the foot where Walk has it, the knee where a thigh and shin of their Walk lengths meet, on Walk's side of the
 * hip-to-foot line. Null if the leg lacks a track, or if Walk's foot does not keep to the shin's line (not this rig).
 */
function bendLeg(
  src: Tracks, pelvisPos: Track, pelvisRot: Track | undefined, upper: string, lowerName: string | undefined, footName: string | undefined,
): [Track, Track][] | null {
  const upperPos = src.get(upper, 'position'), upperRot = src.get(upper, 'quaternion');
  const lowerPos = src.get(lowerName, 'position'), lowerRot = src.get(lowerName, 'quaternion');
  const footPos = src.get(footName, 'position');
  if (!upperPos || !upperRot || !lowerPos || !lowerRot || !footPos) return null;

  const atPelvis = sampler(pelvisPos), atPelvisRot = pelvisRot ? sampler(pelvisRot) : null;
  const atUpper = sampler(upperPos), atUpperRot = sampler(upperRot), atLower = sampler(lowerPos), atLowerRot = sampler(lowerRot);
  const atFoot = sampler(footPos);
  const times = Array.from(upperRot.times);
  const upperOut: number[] = [], lowerOut: number[] = [];
  const P = new THREE.Vector3(), Pq = new THREE.Quaternion(), U = new THREE.Vector3(), Uq = new THREE.Quaternion();
  const L = new THREE.Vector3(), Lq = new THREE.Quaternion(), F = new THREE.Vector3();
  const H0 = new THREE.Vector3(), K0 = new THREE.Vector3(), H1 = new THREE.Vector3(), K1 = new THREE.Vector3();
  const thigh0 = new THREE.Quaternion(), shin0 = new THREE.Quaternion(), thigh1 = new THREE.Quaternion(), shin1 = new THREE.Quaternion();
  const d = new THREE.Vector3(), pole = new THREE.Vector3(), ankle = new THREE.Vector3(), from = new THREE.Vector3();
  const to = new THREE.Vector3(), swing = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const shins: number[] = [];

  for (const t of times) {
    atPelvis(t, P);
    if (atPelvisRot) atPelvisRot(t, Pq);
    else Pq.identity();
    atUpper(t, U);
    atUpperRot(t, Uq);
    atLower(t, L);
    atLowerRot(t, Lq);
    atFoot(t, F);

    // Walk's leg, in the pelvis's parent's space: hip, knee, and the shin's rotation.
    H0.copy(U).applyQuaternion(Pq).add(P);
    thigh0.copy(Pq).multiply(Uq);
    K0.copy(L).applyQuaternion(thigh0).add(H0);
    shin0.copy(thigh0).multiply(Lq);
    const a = L.length();
    const b = F.distanceTo(K0);
    shins.push(b);
    // The ankle as the shin holds it, so the shin is turned to the foot whichever axis it lies along.
    ankle.copy(F).sub(K0).applyQuaternion(inv.copy(shin0).invert());

    // The knee bends on the side it bends to in Walk: its offset from the hip-to-foot line.
    d.copy(F).sub(H0).normalize();
    pole.copy(K0).sub(H0);
    pole.addScaledVector(d, -pole.dot(d));

    H1.copy(U).applyQuaternion(Pq).add(P.setY(P.y * (1 - CROUCH_DROP)));
    d.copy(F).sub(H1);
    const reach = THREE.MathUtils.clamp(d.length(), Math.abs(a - b) + 1e-6, a + b - 1e-6);
    d.normalize();
    pole.addScaledVector(d, -pole.dot(d));
    if (pole.lengthSq() < 1e-12) { // a straight leg: bend the knee forward, the way the pelvis faces
      pole.set(0, 0, 1).applyQuaternion(Pq);
      pole.addScaledVector(d, -pole.dot(d));
    }
    pole.normalize();
    const along = (a * a - b * b + reach * reach) / (2 * reach);
    K1.copy(H1).addScaledVector(d, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));

    // Turn the thigh to the new knee, then the shin (on the turned thigh) to the foot.
    from.copy(L).normalize().applyQuaternion(thigh0);
    to.copy(K1).sub(H1).normalize();
    thigh1.copy(thigh0).premultiply(swing.setFromUnitVectors(from, to));
    shin1.copy(thigh1).multiply(Lq);
    from.copy(ankle).normalize().applyQuaternion(shin1);
    to.copy(F).sub(K1).normalize();
    shin1.premultiply(swing.setFromUnitVectors(from, to));

    // Back to each bone's own parent: the thigh's is the pelvis, the shin's the thigh.
    inv.copy(Pq).invert().multiply(thigh1).toArray(upperOut, upperOut.length);
    inv.copy(thigh1).invert().multiply(shin1).toArray(lowerOut, lowerOut.length);
  }

  const shortest = Math.min(...shins), longest = Math.max(...shins);
  if (longest - shortest > SHIN_SLACK * longest) return null;
  return [
    [upperRot, new THREE.QuaternionKeyframeTrack(upperRot.name, times, upperOut)],
    [lowerRot, new THREE.QuaternionKeyframeTrack(lowerRot.name, times, lowerOut)],
  ];
}
