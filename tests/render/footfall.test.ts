import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { BODY_IDS, type BodyId } from '../../src/people/bodies';
import { CAST, type NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import { prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import * as footfall from '../../src/render/footfall';
import { FOOT_DOWN, FootRing, crossed, type FootEvent, type FootMotion } from '../../src/render/footfall';
import { PeopleView } from '../../src/render/people';
import { CLIP_SPEED, GAIT_HOLD, PLAYER_BODY, PlayerFigure, STILL_SPEED } from '../../src/render/playerFigure';
import { footContacts } from './gaitSpeed';
import { loadKit } from './playerHead';
import { synthBody } from './synthBody';

afterEach(() => vi.restoreAllMocks());

/** How far apart two phases of a cycle are, the short way round. */
const apart = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
};

/** Every motion a figure may play, each a clip of `seconds` turning the synthetic rig's Hips (no feet: events stand at the root). */
const MOTIONS: readonly Motion[] = [
  'idle', 'walk', 'jog', 'crouchWalk', 'talk', 'sit', 'lie', 'tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart',
];
function rigKit(seconds = 1): CharacterKit {
  return {
    bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))])),
    clips: new Map(MOTIONS.map((m) => [m, new THREE.AnimationClip(m, seconds, [new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, seconds], [0, 1])])])),
  };
}

/** A copy of each event in the ring now. */
const taken = (ring: FootRing): FootEvent[] => ring.events.slice(0, ring.count).map((e) => ({ ...e }));

/** The player's eye at the base centre, looking north (−z), as the game's camera is. */
function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
  c.position.set(0, 1.6, 0);
  c.updateMatrixWorld(true);
  return c;
}

/** Someone on the way at a walk, `ahead` m north of the eye, `x` m across. */
const walking = (id: NpcId, x: number, ahead: number, speed = 1.2): NpcPose =>
  ({ id, x, z: -ahead, yaw: Math.PI / 2, gait: speed > 2 ? 'jog' : 'walk', speed, activity: 'idle', place: 'campfire', onStage: true });

test('FOOT_DOWN matches the skinned feet', () => {
  const kit = loadKit();
  // FOOT_DOWN's order is footContacts': the left foot first, the skinned vertices at +x of a body facing +z, where its
  // FootL bone stands; the right second, at −x, with FootR.
  for (const body of BODY_IDS) {
    const root = kit.bodies.get(body)!.root, at = new THREE.Vector3();
    expect(root.getObjectByName('FootL')!.getWorldPosition(at).x, body).toBeGreaterThan(0.05);
    expect(root.getObjectByName('FootR')!.getWorldPosition(at).x, body).toBeLessThan(-0.05);
  }
  // Everyone walks and runs; the player's two bodies alone crouch. Carrying, you walk and run as ever (R40): no carry stride.
  const players: readonly BodyId[] = Object.values(PLAYER_BODY);
  const plays: readonly (readonly [FootMotion, readonly BodyId[]])[] = [['walk', BODY_IDS], ['jog', BODY_IDS], ['crouchWalk', players]];
  expect(Object.keys(FOOT_DOWN).sort()).toEqual(plays.map(([m]) => m).sort());
  for (const m of ['carry', 'carryRun', 'idle', 'talk']) expect(footfall.paceOf(m), m).toBeNull();
  for (const [motion, bodies] of plays) {
    for (const body of bodies) {
      const feet = footContacts(kit, body, motion);
      for (const k of [0, 1] as const) {
        expect(apart(FOOT_DOWN[motion][k], feet[k].down), `${motion} ${body} ${k === 0 ? 'left' : 'right'}`).toBeLessThanOrEqual(0.02);
      }
    }
  }
}, 120_000);

test('a walking figure makes two events a cycle, a still one none, a hidden one none', () => {
  const kit = loadKit(), fig = new PlayerFigure('man'), ring = new FootRing(), dt = 1 / 60;
  fig.setKit(kit);
  expect(fig.ready).toBe(true);
  let z = 0;
  /** `frames` frames going north at `speed` m/s (0: standing), shown or not, crouched or not: every event they made, and where the body stood at each. */
  const go = (frames: number, speed: number, shown = true, crouched = false): { e: FootEvent; z: number }[] => {
    const out: { e: FootEvent; z: number }[] = [];
    for (let k = 0; k < frames; k++) {
      z -= speed * dt;
      ring.clear();
      fig.update(0, 0, z, 0, crouched, shown, dt);
      fig.feet(ring, false);
      for (const e of taken(ring)) out.push({ e, z });
    }
    return out;
  };
  go(GAIT_HOLD + 2, 0);
  for (const [speed, motion] of [[1.2, 'walk'], [3, 'jog']] as const) {
    go(GAIT_HOLD + 30, speed); // into the stride, its fade done
    const seconds = 8, made = go(seconds * 60, speed);
    const cycles = (seconds * (speed / CLIP_SPEED[motion])) / kit.clips.get(motion)!.duration;
    expect(Math.abs(made.length - 2 * cycles), `${motion}: ${made.length} in ${cycles.toFixed(2)} cycles`).toBeLessThanOrEqual(1);
    // Each the player's, not at a run (no sprint, whatever the clip: R33), and at a foot: beside the body, the left
    // (facing north, at −x) and the right (at +x) by turns.
    for (let i = 0; i < made.length; i++) {
      const { e, z: at } = made[i];
      expect([e.who, e.run], motion).toEqual([-1, false]);
      expect(Math.hypot(e.x, e.z - at), motion).toBeLessThan(0.6);
      expect(Math.abs(e.x), motion).toBeGreaterThan(0.03);
      if (i > 0) expect(Math.sign(e.x), `${motion} event ${i}`).toBe(-Math.sign(made[i - 1].e.x));
    }
  }
  // Still: standing, a crouch held, and a creep under STILL_SPEED.
  expect(go(120, 0)).toHaveLength(0);
  expect(go(120, 0, true, true)).toHaveLength(0);
  expect(go(120, STILL_SPEED * 0.9)).toHaveLength(0);
  // Hidden (first person): walking and running, none.
  expect(go(240, 1.2, false)).toHaveLength(0);
  expect(go(240, 3, false)).toHaveLength(0);
  // Shown again, it steps.
  expect(go(240, 1.2).length).toBeGreaterThan(4);
}, 60_000);

test('a change of stride steps by the new clip from its first frame: no false step at the switch', () => {
  const kit = rigKit(), fig = new PlayerFigure('man'), ring = new FootRing(), dt = 1 / 60;
  fig.setKit(kit);
  const action = (): THREE.AnimationAction => (fig as unknown as { built: { action: THREE.AnimationAction } }).built.action;
  let z = 0;
  const frame = (speed: number): number => {
    z -= speed * dt;
    ring.clear();
    fig.update(0, 0, z, 0, false, true, dt);
    fig.feet(ring, false);
    return ring.count;
  };
  frame(0);
  // Walk till the walk's phase is past its left foot's touch-down and short of the jog's (0.66): a switch read across the
  // two clips (the walk's phase before, the jog's after) would pass the jog's.
  let made = 0;
  for (let k = 0; k < 600 && !(action().getClip().name === 'walk' && action().time > FOOT_DOWN.walk[0] + 0.02 && action().time < 0.62); k++) made += frame(1.2);
  expect(made).toBeGreaterThan(0);
  expect(action().getClip().name).toBe('walk');
  // Up to a run: the walk plays on GAIT_HOLD − 1 frames, then the jog from its start; none of those frames passes a foot.
  for (let k = 0; k < GAIT_HOLD + 3; k++) expect(frame(4), `frame ${k}`).toBe(0);
  expect(action().getClip().name).toBe('jog');
  // On it steps by the jog's own phases: your walk's 4 m/s, not a sprint, so not at a run (R33).
  const runs: boolean[] = [];
  for (let k = 0; k < 120; k++) {
    frame(4);
    for (let i = 0; i < ring.count; i++) runs.push(ring.events[i].run);
  }
  expect(runs.length).toBeGreaterThan(4);
  expect(runs.every((r) => !r)).toBe(true);
});

test('your walk (4 m/s) plays the jog clip but steps as a walk; only a sprint steps at a run (R33)', () => {
  // The player's touch-downs are at a run as first person's steps are: sprinting (PlayerState.noisy), not by the clip.
  const fig = new PlayerFigure('man'), ring = new FootRing(), dt = 1 / 60;
  fig.setKit(rigKit());
  const clipName = (): string => (fig as unknown as { built: { action: THREE.AnimationAction } }).built.action.getClip().name;
  let z = 0;
  /** `frames` frames north at `speed` m/s, sprinting or not: each event's run flag. */
  const go = (frames: number, speed: number, sprinting: boolean): boolean[] => {
    const runs: boolean[] = [];
    for (let k = 0; k < frames; k++) {
      z -= speed * dt;
      ring.clear();
      fig.update(0, 0, z, 0, false, true, dt);
      fig.feet(ring, sprinting);
      for (let i = 0; i < ring.count; i++) runs.push(ring.events[i].run);
    }
    return runs;
  };
  go(GAIT_HOLD + 30, CONFIG.PLAYER.walk, false);
  expect(clipName()).toBe('jog'); // the walk's 4 m/s is past GAIT_SWITCH: the jog clip plays
  const walked = go(240, CONFIG.PLAYER.walk, false);
  expect(walked.length).toBeGreaterThan(4);
  expect(walked.every((r) => !r)).toBe(true);
  const sprinted = go(240, CONFIG.PLAYER.sprint, true);
  expect(clipName()).toBe('jog');
  expect(sprinted.length).toBeGreaterThan(4);
  expect(sprinted.every((r) => r)).toBe(true);
});

test('people beyond 20 m or on slow animation make none', () => {
  const v = new PeopleView(), cam = camera(), ring = new FootRing(), dt = 1 / 60;
  v.setKit(rigKit());
  const rook = CAST.findIndex((d) => d.id === 'rook');
  /** `frames` frames of rook walking across `ahead` m north of the eye on `tier`, the ring read out to `near` m: the events. */
  const go = (frames: number, ahead: number, tier: 'high' | 'low', near?: number, speed = 1.2): FootEvent[] => {
    const out: FootEvent[] = [];
    for (let k = 0; k < frames; k++) {
      ring.clear();
      v.update([walking('rook', -2 + (k * speed) / 60, ahead, speed)], cam, dt, tier);
      if (near === undefined) v.feet(ring);
      else v.feet(ring, near);
      out.push(...taken(ring));
    }
    return out;
  };
  // Near and fully animated: two a cycle (the walk's clip is 1 s, at 1.2 ÷ CLIP_SPEED.walk), theirs, not at a run,
  // where their root stands (the synthetic body has no feet).
  const near = go(300, 10, 'high');
  const cycles = (5 * 1.2) / CLIP_SPEED.walk;
  expect(Math.abs(near.length - 2 * cycles)).toBeLessThanOrEqual(1);
  for (const e of near) {
    expect([e.who, e.run]).toEqual([rook, false]);
    expect(e.z).toBeCloseTo(-10, 6);
  }
  expect(go(120, 10, 'high', 20, 3).every((e) => e.run && e.who === rook)).toBe(true);
  // Past 20 m, fully animated on High (within its animate distance): none, unless the reading reaches further.
  expect(CONFIG.PEOPLE.draw.animate.high).toBeGreaterThan(25);
  expect(go(300, 25, 'high')).toHaveLength(0);
  expect(go(300, 25, 'high', 30).length).toBeGreaterThan(5);
  // On slow animation (Low's animate distance is 20 m), stepped now and then: none, however far the reading reaches.
  expect(CONFIG.PEOPLE.draw.animate.low).toBeLessThan(25);
  expect(go(300, 25, 'low', 30)).toHaveLength(0);
  // Out of view (behind the eye) or off stage: none.
  expect(go(300, -10, 'high')).toHaveLength(0);
  for (let k = 0; k < 60; k++) {
    ring.clear();
    v.update([{ ...walking('rook', k / 50, 10), onStage: false }], cam, dt, 'high');
    v.feet(ring);
    expect(ring.count).toBe(0);
  }
  // Standing at their work: none.
  for (let k = 0; k < 120; k++) {
    ring.clear();
    v.update([{ ...walking('rook', 0, 10), gait: 'still', speed: 0, activity: 'work', place: 'fields', task: 'tend', since: k / 60 }], cam, dt, 'high');
    v.feet(ring);
    expect(ring.count).toBe(0);
  }
});

test("a person's events are at their feet, the kit's Foot bones", () => {
  const real = loadKit(), body = CAST.find((d) => d.id === 'rook')!.body;
  const v = new PeopleView(), cam = camera(), ring = new FootRing(), dt = 1 / 60;
  v.setKit({ bodies: new Map([[body, real.bodies.get(body)!]]), clips: real.clips });
  const made: { e: FootEvent; x: number }[] = [];
  for (let k = 0; k < 400; k++) {
    const x = -2 + (k * 1.2) / 60;
    ring.clear();
    v.update([walking('rook', x, 10)], cam, dt, 'high');
    v.feet(ring);
    for (const e of taken(ring)) made.push({ e, x });
  }
  expect(made.length).toBeGreaterThan(6);
  // Walking east (+x), facing it: the left foot is north of the body's line (−z), the right south, by turns.
  for (let i = 0; i < made.length; i++) {
    const { e, x } = made[i];
    expect(Math.hypot(e.x - x, e.z + 10)).toBeLessThan(0.6);
    expect(Math.abs(e.z + 10)).toBeGreaterThan(0.03);
    if (i > 0) expect(Math.sign(e.z + 10), `event ${i}`).toBe(-Math.sign(made[i - 1].e.z + 10));
  }
}, 60_000);

test('a second feet() call in the same frame pushes nothing', () => {
  // R25: a frame's touch-downs are put once; asked again before the next update (or with none since), none again.
  const fig = new PlayerFigure('man'), v = new PeopleView(), cam = camera(), ring = new FootRing(), again = new FootRing(), dt = 1 / 60;
  fig.setKit(rigKit());
  v.setKit(rigKit());
  let x = 0, yours = 0, theirs = 0;
  for (let k = 0; k < 300; k++) {
    x += 1.2 * dt;
    ring.clear();
    again.clear();
    fig.update(x, 0, 0, Math.PI / 2, false, true, dt);
    fig.feet(ring, false);
    const mine = ring.count;
    fig.feet(again, false);
    v.update([walking('rook', -2 + x, 10)], cam, dt, 'high');
    v.feet(ring);
    v.feet(again);
    yours += mine;
    theirs += ring.count - mine;
    expect(again.count, `frame ${k}`).toBe(0);
  }
  expect(yours).toBeGreaterThan(4);
  expect(theirs).toBeGreaterThan(4);
});

test('crossed handles the wrap at 1', () => {
  // Forward within the cycle: (from, to], so a phase on its mark counts on the frame that reaches it, and once.
  expect(crossed(0.1, 0.3, 0.2)).toBe(true);
  expect(crossed(0.1, 0.3, 0.3)).toBe(true);
  expect(crossed(0.3, 0.5, 0.3)).toBe(false);
  expect(crossed(0.1, 0.3, 0.05)).toBe(false);
  expect(crossed(0.1, 0.3, 0.6)).toBe(false);
  // Round past 1 to 0: what lies after `from` or up to `to` was passed, nothing between.
  expect(crossed(0.9, 0.1, 0.95)).toBe(true);
  expect(crossed(0.9, 0.1, 0.05)).toBe(true);
  expect(crossed(0.9, 0.1, 0)).toBe(true);
  expect(crossed(0.9, 0.1, 0.1)).toBe(true);
  expect(crossed(0.9, 0.1, 0.5)).toBe(false);
  expect(crossed(0.9, 0.1, 0.9)).toBe(false);
  expect(crossed(0.98, 0.02, FOOT_DOWN.walk[1])).toBe(false);
  // Standing still in the clip (a held view, a crouch held): nothing passed.
  for (const at of [0, 0.3, 0.5, 0.99]) expect(crossed(0.5, 0.5, at)).toBe(false);
});

test('the ring holds 64 a frame, each slot reused, and drops what comes past them', () => {
  const ring = new FootRing(), slots = ring.events;
  expect(slots).toHaveLength(64);
  const each = [...slots];
  for (let i = 0; i < 70; i++) ring.push(i, -i, i % 2 === 0, i - 1);
  expect(ring.count).toBe(64);
  expect(ring.events).toBe(slots);
  expect(ring.events.every((e, i) => e === each[i])).toBe(true);
  expect(ring.events[63]).toEqual({ x: 63, z: -63, run: false, who: 62 });
  ring.clear();
  expect(ring.count).toBe(0);
  ring.push(1, 2, true, -1);
  expect([ring.count, ring.events[0]]).toEqual([1, { x: 1, z: 2, run: true, who: -1 }]);
  expect(ring.events[0]).toBe(each[0]);
});

/** `fn`'s text as it runs, its comments taken out. */
const codeOf = (fn: unknown): string => String(fn).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
/** What makes an object in a function's own text (tests/render/people's reading): a spy cannot see `new` or a literal. */
const ALLOCATES: readonly (readonly [string, RegExp])[] = [
  ['new', /\bnew\s/],
  ['an array literal', /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m],
  ['an object literal', /(?:[=(,:?[]|\breturn)\s*\{/],
  ['a closure', /=>|\bfunction\b(?!\s+\w+\s*\()/],
  ['a spread', /\.\.\./],
  ['a template string', /`/],
  ['an iterator', /\bfor\s*\([^;)]*\bof\b/],
  ['an allocating call', /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort|clone)\(|\bArray\.from\b|\bObject\.(?:keys|values|entries|assign)\b/],
];

test('feet() allocates nothing', () => {
  const kit = loadKit(), fig = new PlayerFigure('woman'), v = new PeopleView(), cam = camera(), ring = new FootRing(), dt = 1 / 60;
  fig.setKit(kit);
  const body = CAST.find((d) => d.id === 'rook')!.body;
  v.setKit({ bodies: new Map([[body, kit.bodies.get(body)!]]), clips: kit.clips });
  const slots = ring.events, each = [...slots];
  const spies = [
    vi.spyOn(THREE.Matrix4.prototype, 'clone'), vi.spyOn(THREE.Vector3.prototype, 'clone'), vi.spyOn(THREE.Quaternion.prototype, 'clone'),
  ];
  // Walking, running and crouching, the player and a person near, a frame hidden now and then.
  const speeds = [1.2, 3, 1.2, 4, 1.5];
  let x = 0, made = 0;
  for (let k = 0; k < 600; k++) {
    const speed = speeds[Math.floor(k / 120)];
    x += speed * dt;
    ring.clear();
    fig.update(x, 0, 0, Math.PI / 2, k >= 480, k % 11 !== 0, dt);
    fig.feet(ring, speed > 3);
    v.update([walking('rook', -2 + x / 4, 8, speed)], cam, dt, 'high');
    v.feet(ring);
    made += ring.count;
  }
  expect(made).toBeGreaterThan(20);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect(ring.events).toBe(slots);
  expect(ring.events.every((e, i) => e === each[i])).toBe(true);
  // What runs each frame, read for what makes an object: the figures' feet and the helpers they call, and the ring.
  const read: [string, unknown][] = [
    ['PlayerFigure.feet', PlayerFigure.prototype.feet], ['PeopleView.feet', PeopleView.prototype.feet],
    ['FootRing.push', FootRing.prototype.push], ['FootRing.clear', FootRing.prototype.clear],
    ['crossed', crossed], ['putFeet', footfall.putFeet], ['phaseOf', footfall.phaseOf], ['paceOf', footfall.paceOf],
  ];
  for (const [name, fn] of read) {
    const text = codeOf(fn);
    expect(text.length, name).toBeGreaterThan(20);
    for (const [what, re] of ALLOCATES) expect(re.test(text), `${name} makes ${what}`).toBe(false);
  }
}, 60_000);
