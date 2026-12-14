import * as THREE from 'three';

// Clips the pack lacks, built in code from its own: keyframe tracks on the bones as GLTFLoader names them. Bones are
// found by case-insensitive parts of their names, read from the tracks, never by full names: the loader sanitises
// them (the pack's UpperArm.L is UpperArmL).

/**
 * The work motions: hands at a job, at something that already stands in the base. Hands hold the tool of the job while
 * working, and are empty otherwise (render/held puts it in the right fist). tend and gather bend to the ground as the
 * pack's PickUp does; the rest stand, over Idle.
 */
export type WorkClipName = 'tend' | 'gather' | 'bench' | 'pound' | 'scan' | 'ring' | 'chart';

export type CodeClipName = 'crouchWalk' | 'talk' | 'chop' | 'dig' | WorkClipName;

/** The rig's own clips a code clip is built from. */
export interface RigClips {
  walk: THREE.AnimationClip;
  idle: THREE.AnimationClip;
  /** PickUp, which tend and gather bend down by. A rig without it gets them over Idle: the hands' work, standing. */
  pickUp?: THREE.AnimationClip;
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

// The work motions. Each is a source clip of the pack's (Idle, or PickUp for the two that bend to the ground) played on
// a time line of its own, with gestures turned in on top. Their angles were found by posing the sixteen real bodies and
// measuring where the fists come to and what they clear (tests/render/workClips holds every one to its numbers).

/** Keys a second of the work motions. */
const WORK_RATE = 30;

/**
 * More axes, measured as the arm axes above were (tests/render/workClips): about YAW a head, a neck or the torso turns
 * to the figure's own left; about an OUT axis an upper arm lifts sideways, away from the body; about a ROLL axis (its
 * own length) it rolls inward, carrying a bent forearm across the front of the body.
 */
const YAW: [number, number, number] = [0, 1, 0];
const OUT_R: [number, number, number] = [1, 0, -0.62];
const OUT_L: [number, number, number] = [1, 0, 0.605];
const ROLL_R: [number, number, number] = [0, -1, 0];
const ROLL_L: [number, number, number] = [0, 1, 0];

/**
 * One arm's pose over the source's own, as four turns in degrees: the upper arm swung forward, lifted out to its side
 * and rolled inward, in that order, and the elbow bent.
 */
type Arm = readonly [swing: number, out: number, roll: number, bend: number];

/** The gestures that hold one arm in the pose `at` gives at each phase. */
function arm(side: 'l' | 'r', at: (phase: number) => Arm): Gesture[] {
  const [swing, out, roll, bend] = side === 'r' ? [UPPER_R, OUT_R, ROLL_R, FORE_R] : [UPPER_L, OUT_L, ROLL_L, FORE_L];
  return [
    { part: 'upperarm', side, axis: swing, degrees: (p) => at(p)[0] },
    { part: 'upperarm', side, axis: out, degrees: (p) => at(p)[1] },
    { part: 'upperarm', side, axis: roll, degrees: (p) => at(p)[2] },
    { part: 'lowerarm', side, axis: bend, degrees: (p) => at(p)[3] },
  ];
}

/** The pose `share` of the way from `a` to `b`. */
const between = (a: Arm, b: Arm, share: number): Arm => [0, 1, 2, 3].map((i) => a[i] + (b[i] - a[i]) * share) as unknown as Arm;
/** A pose `share` of the way from the source's own to `a`. */
const part = (a: Arm, share: number): Arm => between([0, 0, 0, 0], a, share);
/** The pose `a` with `share` of the turns `b` added. */
const plus = (a: Arm, b: Arm, share: number): Arm => [0, 1, 2, 3].map((i) => a[i] + b[i] * share) as unknown as Arm;

/** 0 before the phase `from`, 1 after `to`, smooth between. */
const rise = (p: number, from: number, to: number): number => smooth(THREE.MathUtils.clamp((p - from) / (to - from), 0, 1));
/** 0, up to 1 over the phases `from` to `full`, held, and back to 0 over `hold` to `to`. */
const span = (p: number, from: number, full: number, hold: number, to: number): number => rise(p, from, full) - rise(p, hold, to);
const wave = (turns: number): number => Math.sin(2 * Math.PI * turns);
/** The curve through `low` at 0, `mid` at `at` and `high` at 1, at `u`. */
const through = (low: number, mid: number, high: number, at: number, u: number): number =>
  (low * (u - at) * (u - 1)) / at + (mid * u * (u - 1)) / (at * (at - 1)) + (high * u * (u - at)) / (1 - at);

/**
 * A work motion: how long its loop lasts, the clip it is built over, and its gestures. `at` is the source's own time,
 * as a share 0..1 of its length, at the loop's phase 0..1: it starts at 0 and ends at 0 or 1 (the pack's Idle and PickUp
 * each end as they start). Left out, the source is stretched over the loop, as overIdle stretches Idle. `dip` is the
 * share the pelvis is lowered by at each phase, the knees bent to keep the feet where they stand.
 */
interface Work {
  seconds: number;
  over: 'idle' | 'pickUp';
  at?: (phase: number) => number;
  dip?: (phase: number) => number;
  gestures: readonly Gesture[];
}

/** bench: both hands on a surface in front, at the bottom of the chest. */
const BENCH_ARM: { r: Arm; l: Arm } = { r: [35, -4, 15, 96], l: [35, -1, 15, 96] };
/** A stroke of a hand on the bench: the upper arm swung on and the elbow opened, which slides the fist forward. */
const BENCH_STROKE: Arm = [6, 0, 3, -13];
/** bench's working part of the loop, 0 in the pause at its end; and the strokes, four of each hand, in turn. */
const benchWork = (p: number): number => span(p, 0.03, 0.1, 0.74, 0.82);
const benchStroke = (p: number): number => benchWork(p) * wave(4 * p);

/**
 * bench: hands working on a surface 1.0 to 1.3 m up (a sill, a window box, a rail). Bowed a little over it, the head
 * more; both fists in front of the bottom of the chest, sliding forward and back in turn in small strokes, the shoulders
 * turning a little with them; then a short pause, the hands still, the back a little straighter.
 */
const BENCH: Work = {
  seconds: 3.2,
  over: 'idle',
  gestures: [
    { part: 'torso', axis: BOW, degrees: (p) => 7 + 2 * benchWork(p) },
    { part: 'torso', axis: YAW, degrees: (p) => 2.5 * benchStroke(p) },
    { part: 'head', axis: BOW, degrees: (p) => 9 + 3 * benchWork(p) },
    ...arm('r', (p) => plus(BENCH_ARM.r, BENCH_STROKE, benchStroke(p))),
    ...arm('l', (p) => plus(BENCH_ARM.l, BENCH_STROKE, -benchStroke(p))),
  ],
};

/**
 * A hand's turns over the source's own, in degrees: the forearm rolled about its own length (elbow to wrist), then the
 * fist about its own axes in this order: x (the back of the hand: the knuckles tip toward the thumb), y (wrist to
 * knuckles: the hand rolls on) and z (toward the thumb: the knuckles tip toward the palm).
 */
type Hand = readonly [forearm: number, tip: number, roll: number, bend: number];

/** `share` of the hand's turns `h`. */
const turned = (h: Hand, share: number): Hand => [h[0] * share, h[1] * share, h[2] * share, h[3] * share];

/** The gestures that hold one hand in the turns `at` gives at each phase. Put after the arm's, so the roll is the bent forearm's. */
function hand(side: 'l' | 'r', at: (phase: number) => Hand): Gesture[] {
  return [
    { part: 'lowerarm', side, axis: [0, 1, 0], degrees: (p) => at(p)[0] },
    { part: 'fist', side, axis: [1, 0, 0], degrees: (p) => at(p)[1] },
    { part: 'fist', side, axis: [0, 1, 0], degrees: (p) => at(p)[2] },
    { part: 'fist', side, axis: [0, 0, 1], degrees: (p) => at(p)[3] },
  ];
}

/**
 * pound: the right arm at the strike, the elbow at the hip and the fist low in front of the belly; and raised: the elbow
 * forward and out at shoulder height, the fist beside the ear, out to the side of the head.
 */
const POUND_DOWN: Arm = [18, 4, 38, 130];
const POUND_UP: Arm = [81, 20, -29, 112];
/**
 * The right hand at the strike, rolled so the fist's thumb side, where a headed tool's head comes out (render/held),
 * points forward and down to the work: 40 degrees below level at the first beat and 49 at the second, on every body.
 * Found by searching the arm's, the forearm's and the wrist's turns (with POUND_DOWN, POUND_HOLD and the torso's) for
 * the thumb side nearest 60 degrees down, straight ahead, with the left fist on the haft, while the fist stays 0.95 to
 * 1.05 m up on Chef_Male (the bulkiest), the elbow at least 0.2 m out at the body's side, and no arm deeper in the
 * trunk than Idle's. The roll is shared between the forearm and the wrist so neither twists its skin far; together
 * they are past where a real forearm turns (123 degrees, with the upper arm rolled in 38): the price of the head on the
 * thumb side of a hand held at the belly.
 */
const POUND_HAND: Hand = [74, 30, 49, 2];
/**
 * The left arm and hand at the strike: forward and a little across, the fist on the haft about 0.13 m on from the right
 * toward the tool's head (0.14 to 0.16 m between the two fists' middles at the beats, on every body), its thumb side
 * along the haft. On the raise it lets go, back to bench's place in front of the chest.
 */
const POUND_HOLD: Arm = [74, -36, 45, 18];
const POUND_HOLD_HAND: Hand = [22, 30, 9, -4];
/** The torso at the strike: bowed over the work and turned a little to the left, the right shoulder brought forward. */
const POUND_BOW = 15;
const POUND_TURN = 25;
/**
 * Between the two the forearm is rolled further out, by these turns at the middle of the way: the fist goes up and
 * comes down round the outside of the widest head's hair, not straight past the face.
 */
const POUND_ROUND: Arm = [0, 0, -18, 0];

/**
 * How far the hands are lifted, ready, at the end of pound's rest (a share of the raise): Idle's sway under the bowed
 * body sinks the resting fist 2 cm over the rest, and without it the loop's start, not a strike, would be the fist's
 * lowest point.
 */
const POUND_READY = 0.04;

/**
 * pound's lift, 0 (the fist on the surface) to 1 (raised beside the head), twice: a raise, a moment at the top, a
 * strike that speeds up until it lands, a beat on the surface; and after the second, a rest, the hands lifting a touch
 * (POUND_READY) toward its end, ready for the next.
 */
function poundLift(p: number): number {
  for (const start of [0.03, 0.38]) {
    const q = p - start;
    if (q < 0 || q >= 0.3) continue;
    if (q < 0.19) return start === 0.03 ? POUND_READY + (1 - POUND_READY) * smooth(q / 0.19) : smooth(q / 0.19);
    if (q < 0.23) return 1;
    return 1 - ((q - 0.23) / 0.07) ** 2;
  }
  if (p < 0.03) return POUND_READY;
  return p > 0.72 ? POUND_READY * smooth((p - 0.72) / 0.28) : 0;
}

/**
 * pound: a headed tool (a hammer, a hoe, an axe) in both hands, struck down to the work in front. The right fist is
 * raised beside the right ear, well out to the side of the head (never in front of it), the left letting go and
 * waiting in front of the chest; then struck down low in front, the left hand back on the haft below the right: twice,
 * then a rest with both hands on the tool at the work. The body bows and turns into each strike and straightens on the
 * raise, the right shoulder drawn back with it.
 */
const POUND: Work = {
  seconds: 2.4,
  over: 'idle',
  gestures: [
    { part: 'torso', axis: BOW, degrees: (p) => POUND_BOW - (POUND_BOW - 2) * poundLift(p) },
    { part: 'torso', axis: YAW, degrees: (p) => POUND_TURN - (POUND_TURN + 6) * poundLift(p) },
    { part: 'head', axis: BOW, degrees: (p) => 9 - 4 * poundLift(p) },
    ...arm('l', (p) => between(POUND_HOLD, BENCH_ARM.l, poundLift(p))),
    ...hand('l', (p) => turned(POUND_HOLD_HAND, 1 - poundLift(p))),
    ...arm('r', (p) => plus(between(POUND_DOWN, POUND_UP, poundLift(p)), POUND_ROUND, 4 * poundLift(p) * (1 - poundLift(p)))),
    ...hand('r', (p) => turned(POUND_HAND, 1 - poundLift(p))),
  ],
};

/**
 * scan's look, −1 (to the figure's right) to 1 (to its left): round to the left and held, across to the right and
 * held, and back to the front.
 */
function scanLook(p: number): number {
  return rise(p, 0, 0.14) - 2 * rise(p, 0.38, 0.62) + rise(p, 0.86, 1);
}

/**
 * scan: a lookout or a runner looking round. The head turns 45 degrees to one side, holds, 45 to the other, holds: the
 * torso gives 12 of it, the neck and the head the rest. The arms hang as Idle has them.
 */
const SCAN: Work = {
  seconds: 6,
  over: 'idle',
  gestures: [
    { part: 'torso', axis: YAW, degrees: (p) => 12 * scanLook(p) },
    { part: 'neck', axis: YAW, degrees: (p) => 13 * scanLook(p) },
    { part: 'head', axis: YAW, degrees: (p) => 20 * scanLook(p) },
  ],
};

/**
 * ring: either arm (the two are posed alike, the fists side by side on the rope) at the bottom of the pull, the fists in
 * front of the chest; part of the way up; and at the top, as high as the fists reach with the forearms still clear of
 * the widest head in front of the face. The rig's arms are short for its head: that top is short of the head's own.
 */
const RING_LOW: Arm = [52, 2, 26, 96];
const RING_MID: Arm = [87, 10, 6, 70];
const RING_HIGH: Arm = [123, 22, 0, 9];
/** How far up the pull RING_MID stands, 0 the bottom and 1 the top. */
const RING_MID_AT = 0.57;
/** The axes about which each shoulder lifts toward the ear, measured as the arm axes were. */
const SHRUG_R: [number, number, number] = [0, 0, -1];
const SHRUG_L: [number, number, number] = [0, 0, 1];

// The staged lift uses the shoulders for height. Straighten the elbows as the hands
// approach the face and trace a shallow arc inwards so the fingers stay separated.
// The right hand leads the left slightly throughout the motion.
function chopArm(p: number, lead: number): Arm {
  const up = lift(p);
  return [53 + lead + 70 * up, -12.5 + 33.5 * up - 28 * up * (1 - up), 13 * (1 - up), 14 - 5 * up];
}

const CHOP_GESTURES: readonly Gesture[] = [
  { part: 'torso', axis: BOW, degrees: (p) => 20 - 25 * lift(p) },
  { part: 'head', axis: BOW, degrees: (p) => -8 + 6 * lift(p) },
  { part: 'shoulder', side: 'r', axis: SHRUG_R, degrees: (p) => 18 * lift(p) },
  { part: 'shoulder', side: 'l', axis: SHRUG_L, degrees: (p) => 18 * lift(p) },
  ...arm('r', (p) => chopArm(p, 2)),
  ...arm('l', (p) => chopArm(p, -2)),
];

/**
 * ring's hands on the rope, 0 (down at the chest) to 1 (up at the top of their reach): a moment at the top, the pull
 * down in 0.56 s, a beat at the bottom, and up again with the rope in 1 s.
 */
const ringUp = (p: number): number => 1 - rise(p, 0.08, 0.36) + rise(p, 0.46, 0.96);
const ringArm = (p: number): Arm => [0, 1, 2, 3].map((i) => through(RING_LOW[i], RING_MID[i], RING_HIGH[i], RING_MID_AT, ringUp(p))) as unknown as Arm;

/**
 * ring: pulling a bell rope that hangs just in front. Both fists together ahead of the face: they reach up the rope,
 * the shoulders lifted and the head tipped back to look up it; pull it down to the chest, the torso bowing and the knees
 * giving with the pull; and rise with it again, slower. One pull a loop (2 s, the bell's own beat).
 */
const RING: Work = {
  seconds: 2,
  over: 'idle',
  dip: (p) => 0.05 * (1 - ringUp(p)),
  gestures: [
    { part: 'torso', axis: BOW, degrees: (p) => 6 - 9 * ringUp(p) },
    { part: 'head', axis: BOW, degrees: (p) => -20 * ringUp(p) },
    { part: 'shoulder', side: 'r', axis: SHRUG_R, degrees: (p) => 18 * ringUp(p) },
    { part: 'shoulder', side: 'l', axis: SHRUG_L, degrees: (p) => 18 * ringUp(p) },
    ...arm('r', ringArm),
    ...arm('l', ringArm),
  ],
};

/**
 * chart: the right arm with its fist at the board, between the shoulder and the eye: where a line of writing starts, in
 * front of the right shoulder; where it ends, further out to the right; and off the board, lower, to read it.
 */
const CHART_NEAR: Arm = [98, 12, 4, 40];
const CHART_FAR: Arm = [91, 26, 4, 43];
const CHART_REST: Arm = [83, 22, 6, 56];
/** chart's writing part of the loop, 0 in the pause; how far along its line the hand is; and the hand's quick strokes. */
const chartWrite = (p: number): number => span(p, 0.04, 0.1, 0.5, 0.58);
const chartAlong = (p: number): number => rise(p, 0.08, 0.52);
const chartStroke = (p: number): number => chartWrite(p) * wave(9 * p);

/**
 * chart: writing on a wall board. The right fist is up at the board, between shoulder and eye height; for half the loop
 * it makes short strokes up and down, working along a line away from the face; then it comes off the board and the
 * head lifts to read what is there. The head is tipped up and turned a little toward the hand. The left arm hangs.
 */
const CHART: Work = {
  seconds: 3.6,
  over: 'idle',
  gestures: [
    { part: 'torso', axis: YAW, degrees: () => 4 },
    { part: 'head', axis: BOW, degrees: (p) => -11 + 4 * chartWrite(p) },
    { part: 'head', axis: YAW, degrees: (p) => -4 - 6 * chartWrite(p) },
    ...arm('r', (p) => plus(between(CHART_REST, between(CHART_NEAR, CHART_FAR, chartAlong(p)), chartWrite(p)), [2.5, 0, 0, -3], chartStroke(p))),
  ],
};

/** gather's seconds: PickUp as it is, and the whole loop. */
const GATHER_PICK = 1.25;
const GATHER_SECONDS = 3.2;
/** gather: both arms holding what was picked up, the forearms raised in front at the waist. */
const GATHER_HOLD: { r: Arm; l: Arm } = { r: [24, -4, 9, 81], l: [24, -2, 10, 81] };
/** gather's hold, 0 to 1: the arms come up as the body does, hold for 1.3 s, and are lowered. */
const gatherHold = (p: number): number => span(p, 1.0 / GATHER_SECONDS, 1.4 / GATHER_SECONDS, 2.65 / GATHER_SECONDS, 3.1 / GATHER_SECONDS);

/**
 * gather: picking something up off the ground and holding it. PickUp once, at its own speed; then standing, both
 * forearms raised in front at the waist as if holding the thing, the head bowed to it; then the arms are lowered.
 */
const GATHER: Work = {
  seconds: GATHER_SECONDS,
  over: 'pickUp',
  at: (p) => Math.min(1, (p * GATHER_SECONDS) / GATHER_PICK),
  gestures: [
    { part: 'torso', axis: BOW, degrees: (p) => -3 * gatherHold(p) },
    { part: 'head', axis: BOW, degrees: (p) => 8 * gatherHold(p) },
    ...arm('r', (p) => part(GATHER_HOLD.r, gatherHold(p))),
    ...arm('l', (p) => part(GATHER_HOLD.l, gatherHold(p))),
  ],
};

/** tend's seconds: going down, staying down, coming up, and the whole loop (the rest of it standing). */
const TEND_DOWN = 0.7;
const TEND_LOW = 2.5;
const TEND_UP = 0.8;
const TEND_SECONDS = 4.5;
/** The share of PickUp tend stays down at: its right hand at its lowest, still on its own side. */
const TEND_SHARE = 0.42;
/**
 * tend: each arm reaching to the ground in front of its own foot, and pulled back from it, the elbow drawn up behind.
 * They are turns over PickUp's own arms there, which differ: its right reaches down, its left rests on the knee.
 */
const TEND_REACH: { r: Arm; l: Arm } = { r: [1.5, 2.7, 0, 17.5], l: [55, 38, 0, -49] };
const TEND_PULL: { r: Arm; l: Arm } = { r: [-33, -10.5, 20, 71.5], l: [15.7, 4.7, -42, 8] };
/** tend's time in its low part, 0 to 1 (and outside it). */
const tendLow = (p: number): number => (p * TEND_SECONDS - TEND_DOWN) / TEND_LOW;
/** How far the arms are in their low work, 0 to 1: they reach as the body nears the ground and let go as it starts up. */
const tendWork = (p: number): number => span(p, 0.3 / TEND_SECONDS, TEND_DOWN / TEND_SECONDS, (TEND_DOWN + TEND_LOW - 0.1) / TEND_SECONDS, (TEND_DOWN + TEND_LOW + 0.3) / TEND_SECONDS);
/** Which hand reaches, 1 the right and −1 the left: two reaches of each, in turn. */
const tendTurn = (p: number): number => wave(2 * tendLow(p));

/**
 * tend: weeding or picking a low row by hand, or bending over someone lying down. Down as PickUp's first part goes;
 * 2.5 s there, the two hands reaching to the ground and pulling back in turn, the shoulders swaying with them and the
 * body bobbing a little; up as the rest of PickUp comes up; and a breath standing straight.
 */
const TEND: Work = {
  seconds: TEND_SECONDS,
  over: 'pickUp',
  at: (p) => {
    const t = p * TEND_SECONDS;
    if (t < TEND_DOWN) return (TEND_SHARE * t) / TEND_DOWN;
    if (t < TEND_DOWN + TEND_LOW) return TEND_SHARE + 0.015 * wave(4 * tendLow(p)) * span(tendLow(p), 0, 0.1, 0.9, 1);
    return Math.min(1, TEND_SHARE + ((1 - TEND_SHARE) * (t - TEND_DOWN - TEND_LOW)) / TEND_UP);
  },
  gestures: [
    { part: 'torso', axis: BOW, degrees: (p) => 10 * tendWork(p) },
    { part: 'torso', axis: YAW, degrees: (p) => 5 * tendWork(p) * tendTurn(p) },
    ...arm('r', (p) => part(between(TEND_PULL.r, TEND_REACH.r, (1 + tendTurn(p)) / 2), tendWork(p))),
    ...arm('l', (p) => part(between(TEND_PULL.l, TEND_REACH.l, (1 - tendTurn(p)) / 2), tendWork(p))),
  ],
};

const WORKS: Record<WorkClipName, Work> = { tend: TEND, gather: GATHER, bench: BENCH, pound: POUND, scan: SCAN, ring: RING, chart: CHART };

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
/**
 * The part of `clip` from `from` to `to` s as a clip of its own that goes round with no jump: sampled `rate` times a
 * second, and what the pose at `to` differs from the pose at `from` by is taken out evenly over the round, so its last
 * key is its first to the bit and no key moves by more than that difference. For a round of a work's strokes (people/work
 * TASK_STROKES), played over and over by someone who works for as long as they like: the two ends are the same moment
 * of the work, but not of the breath under it. Built once when a figure is made, never in a frame.
 */
export function roundClip(clip: THREE.AnimationClip, from: number, to: number, rate = 60): THREE.AnimationClip {
  const length = to - from, keys = Math.max(2, Math.round(length * rate));
  const times = Float32Array.from({ length: keys + 1 }, (_, k) => (k / keys) * length);
  const first = new THREE.Quaternion(), last = new THREE.Quaternion(), off = new THREE.Quaternion(), q = new THREE.Quaternion();
  const none = new THREE.Quaternion();
  const tracks = clip.tracks.map((track) => {
    const Kind = track.constructor as new (name: string, times: Float32Array, values: Float32Array) => THREE.KeyframeTrack;
    const size = track.getValueSize();
    const interpolant = (track as THREE.KeyframeTrack & { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const values = new Float32Array((keys + 1) * size);
    for (let k = 0; k <= keys; k++) values.set(interpolant.evaluate(from + times[k]) as ArrayLike<number>, k * size);
    const end = keys * size;
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      // The turn that takes the last pose to the first, the short way round; so much of it at each key as the round is done.
      first.fromArray(values, 0);
      last.fromArray(values, end);
      if (first.dot(last) < 0) last.set(-last.x, -last.y, -last.z, -last.w);
      off.copy(first).multiply(last.invert());
      for (let k = 1; k < keys; k++) {
        q.copy(none).slerp(off, k / keys).multiply(last.fromArray(values, k * size)).normalize().toArray(values, k * size);
      }
    } else {
      for (let k = 1; k < keys; k++) {
        for (let i = 0; i < size; i++) values[k * size + i] += (values[i] - values[end + i]) * (k / keys);
      }
    }
    values.copyWithin(end, 0, size);
    return new Kind(track.name, times, values);
  });
  return new THREE.AnimationClip(`${clip.name}:round`, length, tracks);
}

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
    case 'tend':
    case 'gather':
    case 'bench':
    case 'pound':
    case 'scan':
    case 'ring':
    case 'chart':
      return worked(name, rig);
  }
}

/** A clip built in code from the rig's own: crouchWalk on Walk; talk, dig and chop over Idle; the work motions over Idle or PickUp. */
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
 * A source track is held still when no key's value strays from its first key's by more than this. The pack's clips keep
 * most bones' places and sizes, and many of their turns, fixed but for the exporter's rounding: 2e-5 at most, measured
 * on Idle and PickUp, where the least any track really moves is 2.7e-3 (the sway of Idle's pelvis).
 */
const STILL = 1e-4;

/** Whether `track` is held still: every key within STILL of the first. */
function still(track: Track): boolean {
  const size = track.getValueSize();
  for (let i = size; i < track.values.length; i++) if (Math.abs(track.values[i] - track.values[i % size]) > STILL) return false;
  return true;
}

/**
 * A work motion: every track of its source, sampled along the work's own time line, with its gestures turned in on top
 * of the bones' rotations, WORK_RATE keys a second. The tracks share one array of times, and a track the source holds
 * still (see STILL) and no gesture turns keeps two keys, both its first, so a motion costs the kit little more than the
 * bones that move in it. The last key is a copy of the first: the loop closes to the bit, so a work's own shapes must
 * end where they start or the last step would jump. It is built at bake time, in one go, with no stops.
 */
function worked(name: WorkClipName, rig: RigClips): THREE.AnimationClip {
  const work = WORKS[name];
  const source = (work.over === 'pickUp' && rig.pickUp) || rig.idle;
  const at = work.at ?? ((phase: number) => phase);
  const src = finish(parseTracks(source));
  const keys = Math.round(work.seconds * WORK_RATE);
  const times = Float32Array.from({ length: keys + 1 }, (_, k) => (k / keys) * work.seconds);
  const ends = Float32Array.of(0, work.seconds);
  // Each gesturing bone's turns, by its name, in the order they are made.
  const turns = new Map<string, { axis: THREE.Vector3; degrees: (phase: number) => number }[]>();
  for (const g of work.gestures) {
    const bone = src.find(g.part, g.side);
    if (bone === undefined || !src.get(bone, 'quaternion')) continue;
    if (!turns.has(bone)) turns.set(bone, []);
    turns.get(bone)!.push({ axis: new THREE.Vector3(...g.axis).normalize(), degrees: g.degrees });
  }
  // A work that dips moves the pelvis and turns the legs' bones, so those keep every key though the source holds them still.
  const pelvis = PELVIS_PARTS.map((p) => src.find(p)).find((b) => src.get(b, 'position'));
  const dips = (bone: string, property: string): boolean =>
    work.dip !== undefined && (property === 'position' ? bone === pelvis : property === 'quaternion' && /upperleg|lowerleg/i.test(bone));
  const q = new THREE.Quaternion(), turn = new THREE.Quaternion();
  const tracks = source.tracks.map((track) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    const own = propertyName === 'quaternion' ? turns.get(nodeName) : undefined;
    const Kind = track.constructor as new (name: string, times: Float32Array, values: Float32Array) => Track;
    const size = track.getValueSize();
    if (!own && !dips(nodeName, propertyName) && still(track)) {
      const values = new Float32Array(2 * size);
      values.set(track.values.subarray(0, size));
      values.copyWithin(size, 0, size);
      return new Kind(track.name, ends, values);
    }
    const interpolant = (track as Track & { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const values = new Float32Array(times.length * size);
    for (let k = 0; k < keys; k++) {
      const phase = k / keys;
      const v = interpolant.evaluate(at(phase) * source.duration);
      if (!own) {
        values.set(v, k * size);
        continue;
      }
      q.fromArray(v);
      for (const g of own) q.multiply(turn.setFromAxisAngle(g.axis, THREE.MathUtils.degToRad(g.degrees(phase))));
      q.toArray(values, k * size);
    }
    values.copyWithin(keys * size, 0, size);
    return new Kind(track.name, times, values);
  });
  if (work.dip) dipPelvis(tracks, work.seconds, work.dip);
  return new THREE.AnimationClip(name, work.seconds, tracks);
}

/**
 * Lowers the pelvis of a work's tracks by the share `dip` gives at each phase, and bends each knee to keep its foot
 * where it stands, as crouchWalk does for Walk. The pelvis's and the legs' tracks hold every key (worked sees to it) and
 * are written in place. On a rig with no legs, or whose legs cannot be bent to their feet, nothing is lowered.
 */
function dipPelvis(tracks: Track[], seconds: number, dip: (phase: number) => number): void {
  const src = new Tracks();
  for (const t of tracks) src.add(t);
  const pelvis = PELVIS_PARTS.map((p) => src.find(p)).find((b) => src.get(b, 'position'));
  const pelvisPos = src.get(pelvis, 'position');
  if (!pelvisPos) return;
  const drop = (time: number): number => dip(time / seconds);
  const bent: [Track, Track][] = [];
  for (const upper of src.bones.filter((b) => b.toLowerCase().includes('upperleg'))) {
    const side = upper.toLowerCase().replace('upperleg', '');
    const leg = finish(bendLeg(src, pelvisPos, src.get(pelvis, 'quaternion'), upper, src.find('lowerleg', side), src.find('foot', side), drop));
    if (!leg) return;
    bent.push(...leg);
  }
  if (bent.length === 0) return;
  // The legs were bent from the pelvis as the source has it: only now is it lowered. Each last key stays its first's copy.
  const last = pelvisPos.times.length - 1;
  for (let k = 0; k < last; k++) pelvisPos.values[3 * k + 1] *= 1 - drop(pelvisPos.times[k]);
  pelvisPos.values.copyWithin(3 * last, 0, 3);
  for (const [from, to] of bent) {
    from.values.set(to.values);
    from.values.copyWithin(4 * last, 0, 4);
  }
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
    const bent = yield* bendLeg(src, pelvisPos!, pelvisRot, upper, src.find('lowerleg', side), src.find('foot', side), () => CROUCH_DROP);
    if (bent) for (const [from, to] of bent) replaced.set(from, to);
  }

  const tracks = walk.tracks.map((t) => replaced.get(t) ?? t.clone());
  return new THREE.AnimationClip('crouchWalk', walk.duration, tracks);
}

/**
 * New rotation tracks for one leg's upper and lower bones, at the upper bone's keys: the hip lowered with the pelvis,
 * the foot where Walk has it, the knee where a thigh and shin of their Walk lengths meet, on Walk's side of the
 * hip-to-foot line. Null if the leg lacks a track, or if Walk's foot does not keep to the shin's line (not this rig).
 * `drop` is the share the pelvis is lowered by at each key's time. (Walk here is whichever clip `src` holds: crouchWalk
 * bends Walk's legs, a work that dips its own.)
 */
function* bendLeg(
  src: Tracks, pelvisPos: Track, pelvisRot: Track | undefined, upper: string, lowerName: string | undefined, footName: string | undefined,
  drop: (time: number) => number,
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

    H1.copy(U).applyQuaternion(Pq).add(P.setY(P.y * (1 - drop(t))));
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
