import * as THREE from 'three';

// Clips the pack lacks, built in code from its own: keyframe tracks on the bones as GLTFLoader names them. Bones are
// found by case-insensitive parts of their names, read from the tracks, never by full names: the loader sanitises
// them (the pack's UpperArm.L is UpperArmL).

export type CodeClipName = 'crouchWalk' | 'talk' | 'chop' | 'dig' | 'walkBack' | 'lookAround' | 'wave' | 'point';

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

/** Keys a second of the clips built over Idle (talk, dig, chop). */
const KEY_RATE = 30;

/**
 * A turn of one bone in its own space, over Idle's pose: an axis, then degrees as a function of the loop's phase 0..1,
 * every one ending where it starts so the clip loops. The bone is the first whose name holds `part`, and whose rest is
 * `side` if given. On the pack's rig (measured: tests/render/clips) a turn about a head's or the torso's +x bows it
 * forward, and about these arm axes an upper arm or forearm swings forward on its own side.
 */
interface Gesture {
  part: string;
  side?: 'l' | 'r';
  axis: [number, number, number];
  degrees: (phase: number) => number;
}

/** The arm axes that swing each upper arm and forearm forward (and, far enough, up) on its own side. */
const UPPER_R: [number, number, number] = [1, 0, 1.42];
const UPPER_L: [number, number, number] = [1, 0, -1.7];
const FORE_R: [number, number, number] = [1, 0, 0.59];
const FORE_L: [number, number, number] = [1, 0, -0.625];
const BOW: [number, number, number] = [1, 0, 0];
/** About a head's or a neck's own +y, on the pack's rig its up (within 2 degrees, in Idle): it turns to its left. */
const YAW: [number, number, number] = [0, 1, 0];

/** talk: seconds it lasts. */
const TALK_SECONDS = 3;

/**
 * talk's gestures. Head: three nods, each a little deeper toward the middle, with a slow tilt. Right hand: the forearm
 * up in front, beating twice; the left: a smaller lift, out of step.
 */
const TALK_GESTURES: readonly Gesture[] = [
  { part: 'head', axis: BOW, degrees: (p) => (8 + 4 * Math.sin(Math.PI * p) ** 2) * (1 - Math.cos(6 * Math.PI * p)) / 2 },
  { part: 'head', axis: [0, 0, 1], degrees: (p) => 3 * Math.sin(2 * Math.PI * p) },
  { part: 'lowerarm', side: 'r', axis: FORE_R, degrees: (p) => 55 + 12 * Math.sin(4 * Math.PI * p) },
  { part: 'upperarm', side: 'r', axis: UPPER_R, degrees: (p) => 14 + 5 * Math.sin(2 * Math.PI * p) },
  { part: 'lowerarm', side: 'l', axis: FORE_L, degrees: (p) => 25 + 10 * Math.sin(2 * Math.PI * p + Math.PI) },
  { part: 'upperarm', side: 'l', axis: UPPER_L, degrees: (p) => 6 + 3 * Math.sin(2 * Math.PI * p + Math.PI) },
];

/** lookAround: seconds it lasts, and the most each of the neck and the head turns, in degrees (60 between them). */
const LOOK_SECONDS = 6;
const LOOK_NECK = 25;
const LOOK_HEAD = 35;

/**
 * A look's sweep: 0 facing ahead, 1 turned to the left, -1 to the right. A slow turn to the left, a hold, across to the
 * right, a hold, and back ahead for the last moment, so the loop starts and ends facing ahead.
 */
function sweep(p: number): number {
  if (p < 0.2) return smooth(p / 0.2);
  if (p < 0.35) return 1;
  if (p < 0.6) return 1 - 2 * smooth((p - 0.35) / 0.25);
  if (p < 0.75) return -1;
  if (p < 0.95) return -1 + smooth((p - 0.75) / 0.2);
  return 0;
}

/** lookAround: Idle, with the neck and the head turned slowly to the left, then to the right, and back. */
const LOOK_GESTURES: readonly Gesture[] = [
  { part: 'neck', axis: YAW, degrees: (p) => LOOK_NECK * sweep(p) },
  { part: 'head', axis: YAW, degrees: (p) => LOOK_HEAD * sweep(p) },
];

/**
 * The right arm's axes for a wave, solved on the pack's rig at Idle's first key (and checked in tests/render/clips): the
 * upper arm, turned 98 degrees about RAISE_R, points out to the side and up; the forearm on it, 66 about ELBOW_UP_R,
 * points up, the hand over the head; and about WAVE_R the raised forearm swings side to side.
 */
const RAISE_R: [number, number, number] = [0.945, 0, -0.328];
const ELBOW_UP_R: [number, number, number] = [0.634, 0, -0.774];
const WAVE_R: [number, number, number] = [-0.859, 0.146, 0.491];

/** wave: seconds it lasts; the hand swings to and fro four times in it, this many degrees each way. */
const WAVE_SECONDS = 2;
const WAVE_SWINGS = 4;
const WAVE_SWING = 20;

/** wave: the right hand up over the head, waving side to side, the rest of the body in Idle. */
const WAVE_GESTURES: readonly Gesture[] = [
  { part: 'upperarm', side: 'r', axis: RAISE_R, degrees: () => 98 },
  { part: 'lowerarm', side: 'r', axis: ELBOW_UP_R, degrees: () => 66 },
  { part: 'lowerarm', side: 'r', axis: WAVE_R, degrees: (p) => WAVE_SWING * Math.sin(2 * Math.PI * WAVE_SWINGS * p) },
];

/**
 * The right arm's axes for a point, measured as RAISE_R is: the upper arm, turned 87 degrees about POINT_R, points
 * straight ahead at shoulder height, a little out to its side; the forearm, 13 about POINT_FORE_R, straightens on it.
 */
const POINT_R: [number, number, number] = [0.706, 0, 0.708];
const POINT_FORE_R: [number, number, number] = [0.238, 0, -0.971];

/** point: seconds it lasts. */
const POINT_SECONDS = 3;

/** point: the right arm held straight out in front, rising and falling a degree or two with Idle's breath. */
const POINT_GESTURES: readonly Gesture[] = [
  { part: 'upperarm', side: 'r', axis: POINT_R, degrees: (p) => 87 + 2 * Math.sin(2 * Math.PI * p) },
  { part: 'lowerarm', side: 'r', axis: POINT_FORE_R, degrees: () => 13 },
];

/** dig and chop: seconds a stroke takes, and so the loop. */
const WORK_SECONDS = 1.6;

/** 0 to 1 and back over a loop, smooth at both ends: a dig's push into the soil at the middle. */
const push = (p: number): number => (1 - Math.cos(2 * Math.PI * p)) / 2;
const smooth = (x: number): number => x * x * (3 - 2 * x);

/**
 * A chop's lift, 0 (the axe down at the block) to 1 (up over the head): a slow raise over half the loop, a moment at
 * the top, a quick strike, and a beat on the block before the next.
 */
function lift(p: number): number {
  if (p < 0.5) return smooth(p / 0.5);
  if (p < 0.62) return 1;
  if (p < 0.78) return 1 - smooth((p - 0.62) / 0.16);
  return 0;
}

/**
 * dig: a spade worked in front, both hands on its handle. Bowed over it, the push leans in further, the arms reaching
 * down and forward and the forearms straightening; then back up to lift the soil.
 */
const DIG_GESTURES: readonly Gesture[] = [
  { part: 'torso', axis: BOW, degrees: (p) => 14 + 20 * push(p) },
  { part: 'head', axis: BOW, degrees: (p) => -6 * push(p) },
  { part: 'upperarm', side: 'r', axis: UPPER_R, degrees: (p) => 30 + 20 * push(p) },
  { part: 'upperarm', side: 'l', axis: UPPER_L, degrees: (p) => 22 + 16 * push(p) },
  { part: 'lowerarm', side: 'r', axis: FORE_R, degrees: (p) => 40 - 20 * push(p) },
  { part: 'lowerarm', side: 'l', axis: FORE_L, degrees: (p) => 55 - 20 * push(p) },
];

/**
 * chop: an axe in both hands, raised over the head (the hands meet in the middle) and brought down on the block in
 * front, the body leaning back on the raise and into the strike.
 */
const CHOP_GESTURES: readonly Gesture[] = [
  { part: 'torso', axis: BOW, degrees: (p) => 20 - 28 * lift(p) },
  { part: 'head', axis: BOW, degrees: (p) => -8 * (1 - lift(p)) },
  { part: 'upperarm', side: 'r', axis: UPPER_R, degrees: (p) => 35 + 120 * lift(p) },
  { part: 'upperarm', side: 'l', axis: UPPER_L, degrees: (p) => 35 + 120 * lift(p) },
  { part: 'lowerarm', side: 'r', axis: FORE_R, degrees: (p) => 12 + 33 * lift(p) },
  { part: 'lowerarm', side: 'l', axis: FORE_L, degrees: (p) => 12 + 33 * lift(p) },
];

/**
 * How many of an overIdle clip's tracks, and of a crouchWalk leg's keys, are built between two stops: a batch is at most
 * a twentieth of the clip it belongs to (69 tracks, and two legs of 31 keys, on the pack's rig): here a track and a key,
 * the least a pass over them can be cut to, and the set-up before each pass is a stop of its own. A stop only offers the
 * caller a turn. The clips are built at bake time now (npm run bake:kit), so every caller runs the build to its end (finish).
 */
const TRACK_BATCH = 1;
const KEY_BATCH = 1;
/** How many tracks' names are parsed between two stops (about a tenth of the 69 the pack's Walk and Idle have). */
const PARSE_BATCH = 8;
/** How many keys of one gesturing track (the 91 of talk, the 49 of a dig) are worked out between two stops: its first is the cold start of the gesture maths. */
const GESTURE_KEYS = 16;

/** A build that stops at each `yield` for its caller to decide whether to hand the browser a turn. */
export type Steps<T> = Generator<void, T>;

/** Runs a build to its end without stopping. */
export function finish<T>(steps: Steps<T>): T {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

function* codeClipSteps(name: CodeClipName, rig: RigClips): Steps<THREE.AnimationClip> {
  switch (name) {
    case 'crouchWalk':
      return yield* crouchWalk(rig.walk);
    case 'talk':
      return yield* overIdle(rig.idle, 'talk', TALK_SECONDS, TALK_GESTURES);
    case 'dig':
      return yield* overIdle(rig.idle, 'dig', WORK_SECONDS, DIG_GESTURES);
    case 'chop':
      return yield* overIdle(rig.idle, 'chop', WORK_SECONDS, CHOP_GESTURES);
    case 'walkBack':
      return yield* walkBack(rig.walk);
    case 'lookAround':
      return yield* overIdle(rig.idle, 'lookAround', LOOK_SECONDS, LOOK_GESTURES);
    case 'wave':
      return yield* overIdle(rig.idle, 'wave', WAVE_SECONDS, WAVE_GESTURES);
    case 'point':
      return yield* overIdle(rig.idle, 'point', POINT_SECONDS, POINT_GESTURES);
  }
}

/**
 * A clip built in code from the rig's own: crouchWalk and walkBack on Walk; talk, dig, chop, lookAround, wave and point
 * over Idle. walkBack alone reads no bone's name or axes, so it fits any rig's Walk; the others need the pack's.
 */
export function codeClip(name: CodeClipName, rig: RigClips): THREE.AnimationClip {
  return finish(codeClipSteps(name, rig));
}

type Track = THREE.KeyframeTrack;

/** A clip's tracks by bone (case-insensitive name) and property. */
class Tracks {
  private readonly byBone = new Map<string, Map<string, Track>>();
  readonly bones: string[] = [];

  add(t: Track): void {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
    if (!this.byBone.has(nodeName)) {
      this.byBone.set(nodeName, new Map());
      this.bones.push(nodeName);
    }
    this.byBone.get(nodeName)!.set(propertyName, t);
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

/**
 * A clip's tracks, by bone, their names parsed PARSE_BATCH at a time. The first parse compiles three's track-name pattern,
 * about as long as all the rest of a clip's, so it is a stretch of its own: a stop on each side of it.
 */
function* parseTracks(clip: THREE.AnimationClip): Steps<Tracks> {
  const out = new Tracks();
  yield;
  for (const [n, t] of clip.tracks.entries()) {
    if (n === 1 || (n > 1 && n % PARSE_BATCH === 0)) yield;
    out.add(t);
  }
  return out;
}

/** Samples `track` at time `t` into `out` (a Vector3 or a Quaternion), interpolating as the track does. */
type Sampler = <T extends THREE.Vector3 | THREE.Quaternion>(t: number, out: T) => T;

function sampler(track: Track): Sampler {
  // three sets createInterpolant on each track by its interpolation; its typings leave it out.
  const interpolant = (track as Track & { createInterpolant(): THREE.Interpolant }).createInterpolant();
  return (t, out) => out.fromArray(interpolant.evaluate(t)) as typeof out;
}

/**
 * Every Idle track, stretched to `seconds` so it loops as Idle does, with `gestures` turned in on top of the bones'
 * rotations: talk's nods and hand gestures, a dig's or a chop's stroke, over Idle's breathing. A rig without those bones
 * plays Idle, stretched.
 */
function* overIdle(idle: THREE.AnimationClip, name: string, seconds: number, gestures: readonly Gesture[]): Steps<THREE.AnimationClip> {
  const src = yield* parseTracks(idle);
  yield;
  const keys = Math.round(seconds * KEY_RATE);
  const times = Array.from({ length: keys + 1 }, (_, k) => (k / keys) * seconds);
  // Each gesturing bone's turns, by its name.
  const turns = new Map<string, { axis: THREE.Vector3; degrees: (phase: number) => number }[]>();
  for (const g of gestures) {
    const bone = src.find(g.part, g.side);
    if (bone === undefined || !src.get(bone, 'quaternion')) continue;
    if (!turns.has(bone)) turns.set(bone, []);
    turns.get(bone)!.push({ axis: new THREE.Vector3(...g.axis).normalize(), degrees: g.degrees });
  }
  const q = new THREE.Quaternion(), turn = new THREE.Quaternion();
  const tracks: Track[] = [];
  for (let n = 0; n < idle.tracks.length; n++) {
    if (n > 0 && n % TRACK_BATCH === 0) yield;
    const track = idle.tracks[n];
    const interpolant = (track as Track & { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    const own = propertyName === 'quaternion' ? turns.get(nodeName) : undefined;
    // Written straight into the track's own buffer (the type KeyframeTrack keeps), not pushed value by value.
    const size = interpolant.valueSize;
    const values = new Float32Array(times.length * size);
    for (let k = 0; k < times.length; k++) {
      if (own && k > 0 && k % GESTURE_KEYS === 0) yield;
      const phase = times[k] / seconds;
      const v = interpolant.evaluate(phase * idle.duration);
      if (!own) {
        values.set(v, k * size);
        continue;
      }
      q.fromArray(v);
      for (const g of own) q.multiply(turn.setFromAxisAngle(g.axis, THREE.MathUtils.degToRad(g.degrees(phase))));
      q.toArray(values, k * size);
    }
    const Kind = track.constructor as new (name: string, times: number[], values: Float32Array) => Track;
    tracks.push(new Kind(track.name, times, values));
  }
  return new THREE.AnimationClip(name, seconds, tracks);
}

/**
 * Walk played backwards in time: every Walk track, each key at the time as far from the end as it was from the start,
 * so a key at t is at the clip's length less t. The same length as Walk, and it loops as Walk does.
 */
function* walkBack(walk: THREE.AnimationClip): Steps<THREE.AnimationClip> {
  yield;
  const tracks: Track[] = [];
  for (let n = 0; n < walk.tracks.length; n++) {
    if (n > 0 && n % TRACK_BATCH === 0) yield;
    const track = walk.tracks[n];
    const size = track.getValueSize(), keys = track.times.length;
    const times = new Float32Array(keys), values = new Float32Array(track.values.length);
    for (let k = 0; k < keys; k++) {
      const from = keys - 1 - k;
      times[k] = walk.duration - track.times[from];
      values.set(track.values.subarray(from * size, (from + 1) * size), k * size);
    }
    const Kind = track.constructor as new (name: string, times: Float32Array, values: Float32Array) => Track;
    tracks.push(new Kind(track.name, times, values));
  }
  return new THREE.AnimationClip('walkBack', walk.duration, tracks);
}

/**
 * Walk crouched: every Walk track, with the pelvis CROUCH_DROP lower, the torso pitched CROUCH_PITCH forward and the
 * knees bent further to reach the feet. The pack's feet are bones beside the pelvis, under the rig's root (the
 * targets its legs were posed to reach), so they stay where Walk puts them and each leg is bent by two-bone IK, in
 * the plane its knee bends in at that key. The same keys at the same times as Walk: it loops as Walk does.
 */
function* crouchWalk(walk: THREE.AnimationClip): Steps<THREE.AnimationClip> {
  const src = yield* parseTracks(walk);
  yield;
  const replaced = new Map<Track, Track>();

  const pelvis = PELVIS_PARTS.map((p) => src.find(p)).find((b) => src.get(b, 'position'));
  const pelvisPos = src.get(pelvis, 'position');
  if (pelvisPos) {
    const values = Array.from(pelvisPos.values);
    for (let i = 1; i < values.length; i += 3) values[i] *= 1 - CROUCH_DROP;
    replaced.set(pelvisPos, new THREE.VectorKeyframeTrack(pelvisPos.name, Array.from(pelvisPos.times), values));
  }
  yield;

  const torsoRot = src.get(src.find('torso'), 'quaternion');
  if (torsoRot) {
    const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), CROUCH_PITCH);
    const q = new THREE.Quaternion();
    const values = Float32Array.from(torsoRot.values);
    for (let i = 0; i < values.length; i += 4) q.fromArray(values, i).premultiply(pitch).toArray(values, i);
    replaced.set(torsoRot, new THREE.QuaternionKeyframeTrack(torsoRot.name, Array.from(torsoRot.times), Array.from(values)));
  }
  yield;

  const pelvisRot = src.get(pelvis, 'quaternion');
  const uppers = pelvisPos ? src.bones.filter((b) => b.toLowerCase().includes('upperleg')) : [];
  for (const [n, upper] of uppers.entries()) {
    if (n > 0) yield; // between the legs
    const side = upper.toLowerCase().replace('upperleg', ''); // 'l' or 'r'
    const bent = yield* bendLeg(src, pelvisPos!, pelvisRot, upper, src.find('lowerleg', side), src.find('foot', side));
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
function* bendLeg(
  src: Tracks, pelvisPos: Track, pelvisRot: Track | undefined, upper: string, lowerName: string | undefined, footName: string | undefined,
): Steps<[Track, Track][] | null> {
  const upperPos = src.get(upper, 'position'), upperRot = src.get(upper, 'quaternion');
  const lowerPos = src.get(lowerName, 'position'), lowerRot = src.get(lowerName, 'quaternion');
  const footPos = src.get(footName, 'position');
  if (!upperPos || !upperRot || !lowerPos || !lowerRot || !footPos) return null;

  const atPelvis = sampler(pelvisPos), atUpper = sampler(upperPos), atLower = sampler(lowerPos), atFoot = sampler(footPos);
  yield; // the position samplers (an interpolant each) are made above; the rotation ones are another kind, and cold again
  const atPelvisRot = pelvisRot ? sampler(pelvisRot) : null, atUpperRot = sampler(upperRot), atLowerRot = sampler(lowerRot);
  yield;
  const times = Array.from(upperRot.times);
  const upperOut = new Float32Array(4 * times.length), lowerOut = new Float32Array(4 * times.length);
  const P = new THREE.Vector3(), Pq = new THREE.Quaternion(), U = new THREE.Vector3(), Uq = new THREE.Quaternion();
  const L = new THREE.Vector3(), Lq = new THREE.Quaternion(), F = new THREE.Vector3();
  const H0 = new THREE.Vector3(), K0 = new THREE.Vector3(), H1 = new THREE.Vector3(), K1 = new THREE.Vector3();
  const thigh0 = new THREE.Quaternion(), shin0 = new THREE.Quaternion(), thigh1 = new THREE.Quaternion(), shin1 = new THREE.Quaternion();
  const d = new THREE.Vector3(), pole = new THREE.Vector3(), ankle = new THREE.Vector3(), from = new THREE.Vector3();
  const to = new THREE.Vector3(), swing = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const shins: number[] = [];

  for (let k = 0; k < times.length; k++) {
    if (k > 0 && k % KEY_BATCH === 0) yield;
    const t = times[k];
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

    yield; // Walk's leg is read; the first key's reading is cold, and so is its bend below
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
    inv.copy(Pq).invert().multiply(thigh1).toArray(upperOut, 4 * k);
    inv.copy(thigh1).invert().multiply(shin1).toArray(lowerOut, 4 * k);
  }

  const shortest = Math.min(...shins), longest = Math.max(...shins);
  if (longest - shortest > SHIN_SLACK * longest) return null;
  return [
    [upperRot, new THREE.QuaternionKeyframeTrack(upperRot.name, times, upperOut)],
    [lowerRot, new THREE.QuaternionKeyframeTrack(lowerRot.name, times, lowerOut)],
  ];
}
