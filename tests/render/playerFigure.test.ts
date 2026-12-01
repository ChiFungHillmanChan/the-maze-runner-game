import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import type { BodyId } from '../../src/people/bodies';
import { CAST, paletteFor } from '../../src/people/cast';
import { PROPORTIONS, figureYaw, prepareBody, type CharacterKit } from '../../src/render/characters';
import { BODY_PROGRAM } from '../../src/render/figure/bodyMaterial';
import { ShadowWarm } from '../../src/render/gfx/shadowWarm';
import { DEPTH_WAIT_S, FADE, PeopleView } from '../../src/render/people';
import {
  CLIP_SPEED, GAIT_HOLD, GAIT_HYSTERESIS, GAIT_SWITCH, JUMP_SPEED, PLAYER_BODY, PLAYER_IRIS, PLAYER_PALETTE, PlayerFigure, RATE_MAX, RATE_MIN,
  STILL_SPEED, playerGait, type Gait, type PlayerMotion, type Stride,
} from '../../src/render/playerFigure';
import { CONFIG } from '../../src/config';
import { HIGH, LOW, drawCost, tell } from './drawCost';
import { clipGroundSpeed } from './gaitSpeed';
import { loadKit } from './playerHead';
import { SPAWN } from '../../src/core/baseLayout';
import { placeSpot } from '../../src/people/places';
import { sceneFrame, type AnchorCtx } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes';
import { RIG_BONES, skinnedMeshes, synthBody } from './synthBody';

afterEach(() => vi.restoreAllMocks());

const MOTIONS: readonly PlayerMotion[] = ['idle', 'walk', 'jog', 'crouchWalk'];

/** A clip of `seconds` that turns the synthetic rig's Hips about y, so a mixer's progress through it can be read. */
const clip = (name: string, seconds = 1) =>
  new THREE.AnimationClip(name, seconds, [new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, seconds], [0, 1])]);

/**
 * The rigged clip people.test.ts uses: `clip`'s turn of the Hips, and the Head's and both Fists' scale from 1 to 1.1 over
 * the clip, as a pack clip may set them, so a mixer step that the proportions did not follow leaves them at the clip's.
 */
const riggedClip = (name: string, seconds = 1) =>
  new THREE.AnimationClip(name, seconds, [
    new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, seconds], [0, 1]),
    ...RIG_BONES.map((b) => new THREE.VectorKeyframeTrack(`${b}.scale`, [0, seconds], [1, 1, 1, 1.1, 1.1, 1.1])),
  ]);

/**
 * A synthetic kit of `bodies`, each synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }) (a Head bone, and a Face
 * part on it, so it has a face), with a clip for each of the player's motions but those left out.
 */
function kitWith(bodies: readonly BodyId[], without: readonly PlayerMotion[] = []): CharacterKit {
  return {
    bodies: new Map(bodies.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))])),
    clips: new Map(MOTIONS.filter((m) => !without.includes(m)).map((m) => [m, clip(m)])),
  };
}

/** A figure of `body` built from a kit of the player's two bodies. */
function built(body: 'man' | 'woman' = 'man'): { fig: PlayerFigure; kit: CharacterKit } {
  const kit = kitWith([PLAYER_BODY.man, PLAYER_BODY.woman]);
  const fig = new PlayerFigure(body);
  fig.setKit(kit);
  return { fig, kit };
}

/** The skinned meshes under the figure: its body, once built (the face layer's mesh is not skinned). */
const meshCount = (fig: PlayerFigure): number => skinnedMeshes(fig).length;
/** The person root setKit added (not the face layer's mesh). */
const rootOf = (fig: PlayerFigure): THREE.Object3D => fig.children.find((c) => c !== fig.faces.mesh)!;
const bodyOf = (fig: PlayerFigure): THREE.SkinnedMesh => skinnedMeshes(fig)[0];
const materialOf = (fig: PlayerFigure) => bodyOf(fig).material as THREE.MeshPhysicalMaterial;
const mixerOf = (fig: PlayerFigure): THREE.AnimationMixer => (fig as unknown as { built: { mixer: THREE.AnimationMixer } }).built.mixer;
/** The figure's action for `motion` in `kit`. */
const actionOf = (fig: PlayerFigure, kit: CharacterKit, motion: PlayerMotion): THREE.AnimationAction =>
  mixerOf(fig).existingAction(kit.clips.get(motion)!)!;

/** What three's onBeforeCompile makes of a MeshPhysicalMaterial: its shaders and the uniforms it hands the program. */
function compiled(m: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } {
  const lib = THREE.ShaderLib.physical;
  const s = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) };
  m.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return s;
}

/** A renderer as the shadow warm sees one: the shadow map on. */
function warmRenderer(): THREE.WebGLRenderer {
  let target: THREE.WebGLRenderTarget | null = null;
  return {
    shadowMap: { enabled: true, needsUpdate: false },
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => void (target = t),
    render() {},
  } as unknown as THREE.WebGLRenderer;
}

/** `fig` in a scene under a casting sun, as a run's is, and a camera: what a ShadowWarm draws it in. */
function lit(fig: PlayerFigure): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(fig, sun);
  return { scene, camera: new THREE.PerspectiveCamera() };
}

/** The code between a file's `// ---- per call` and `// ---- end of per call` markers (each followed by `region`), comments out. */
function perCall(path: string, region = ''): string {
  const src = readFileSync(path, 'utf8');
  const from = src.indexOf(`// ---- per call${region}\n`), to = src.indexOf(`// ---- end of per call${region}\n`);
  expect(from, path).toBeGreaterThan(0);
  expect(to, path).toBeGreaterThan(from);
  return src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/** One frame at the origin, facing north, standing (it never moves, so it plays idle). */
const step = (fig: PlayerFigure, dt = 1 / 60, shown = true): void => fig.update(0, 0, 0, 0, false, shown, dt);

/**
 * A walker for `fig` along x from `x`, at y 0.3 and z 2, facing north: each call moves it `speed` m/s (flat) for `dt` s,
 * as Game's frames do, crouched or not.
 */
function walker(fig: PlayerFigure, x = 0): (speed: number, dt?: number, crouched?: boolean) => void {
  return (speed, dt = 1 / 60, crouched = false) => {
    x += speed * dt;
    fig.update(x, 0.3, 2, 0, crouched, true, dt);
  };
}

/** The player's speeds (m/s): walking, sprinting, crouched, and a slow step (the arrival's). */
const SPEEDS = { walk: CONFIG.PLAYER.walk, sprint: CONFIG.PLAYER.sprint, crouch: CONFIG.CROUCH.walk, slow: 1.2 } as const;
/** playerGait into a fresh Gait. */
const at = (speed: number, crouched = false, last: PlayerMotion = 'idle'): Gait => playerGait(speed, crouched, last, { motion: 'idle', rate: 1 });
/**
 * How fast the ground slides under the planted foot (m/s) for a body whose clips' natural speeds are `natural`: the
 * body's speed less what the clip at its rate keeps up with.
 */
const slide = (speed: number, g: Gait, natural: Readonly<Record<Stride, number>>): number =>
  g.motion === 'idle' ? speed : speed - natural[g.motion] * g.rate;

test('the player\'s palette and bodies are the spec\'s, and nobody in the cast wears that palette', () => {
  expect(PLAYER_PALETTE).toEqual({ skin: 0xc89a72, hair: 0x2a1a10, shirt: 0x4e6070, trousers: 0x3e3a34, accent: 0x3a2a1e });
  expect(PLAYER_IRIS).toBe(0x3a2414);
  expect(PLAYER_BODY).toEqual({ man: 'Casual_Male', woman: 'Casual_Female' });
  expect(CAST.some((d) => JSON.stringify(paletteFor(d.id)) === JSON.stringify(PLAYER_PALETTE))).toBe(false);
});

test('the clips\' natural ground speeds are the kit\'s: walk, jog and crouchWalk, measured on both bodies with the people\'s proportions on, and the ground slides under a planted foot by at most 0.3 m/s short of the clamp', () => {
  const kit = loadKit(), strides = ['walk', 'jog', 'crouchWalk'] as const;
  const measured = {} as Record<'man' | 'woman', Record<Stride, number>>;
  for (const body of ['man', 'woman'] as const) {
    measured[body] = { walk: 0, jog: 0, crouchWalk: 0 };
    for (const m of strides) measured[body][m] = clipGroundSpeed(kit, PLAYER_BODY[body], m);
  }
  for (const m of strides) {
    // The bodies within 5% of each other, so one number, their mean, serves both.
    expect(Math.abs(measured.woman[m] / measured.man[m] - 1), m).toBeLessThan(0.05);
    expect((measured.man[m] + measured.woman[m]) / 2, m).toBeCloseTo(CLIP_SPEED[m], 2);
  }
  // Walking (4 m/s), a slow step (the arrival's, 1.2 m/s) and a crouch (1.8 m/s) clear the clamp: each body's foot slides
  // under 0.3 m/s. A sprint (7 m/s) hits it: the jog at RATE_MAX keeps up with all but about 1.3 to 1.6 m/s of it.
  for (const body of ['man', 'woman'] as const) {
    for (const [speed, crouched] of [[SPEEDS.walk, false], [SPEEDS.slow, false], [SPEEDS.crouch, true]] as const) {
      const g = at(speed, crouched);
      expect(g.rate, `${body} ${speed}`).toBeGreaterThan(RATE_MIN);
      expect(g.rate, `${body} ${speed}`).toBeLessThan(RATE_MAX);
      expect(Math.abs(slide(speed, g, measured[body])), `${body} ${speed}`).toBeLessThanOrEqual(0.3);
    }
    expect(at(SPEEDS.sprint).rate).toBe(RATE_MAX);
    const sprint = slide(SPEEDS.sprint, at(SPEEDS.sprint), measured[body]);
    expect(sprint, body).toBeGreaterThan(1.2);
    expect(sprint, body).toBeLessThan(1.7);
  }
}, 60_000);

test('playerGait: the motion and its rate by ground speed: walk or jog, whichever plays nearer its own rate, the rate clamped', () => {
  // Walking (4 m/s) jogs; a sprint (7 m/s) jogs at the clamp; a slow step (1.2 m/s) walks; a crouch (1.8 m/s) steps.
  expect(at(SPEEDS.walk)).toEqual({ motion: 'jog', rate: SPEEDS.walk / CLIP_SPEED.jog });
  expect(at(SPEEDS.sprint)).toEqual({ motion: 'jog', rate: RATE_MAX });
  expect(at(SPEEDS.slow)).toEqual({ motion: 'walk', rate: SPEEDS.slow / CLIP_SPEED.walk });
  expect(at(SPEEDS.crouch, true)).toEqual({ motion: 'crouchWalk', rate: SPEEDS.crouch / CLIP_SPEED.crouchWalk });
  // Still: idle at its own rate; a crouch held where it is (rate 0, as a crouch with no step always was).
  expect(at(0)).toEqual({ motion: 'idle', rate: 1 });
  expect(at(STILL_SPEED - 1e-6, false, 'walk')).toEqual({ motion: 'idle', rate: 1 });
  expect(at(STILL_SPEED - 1e-6, false, 'jog')).toEqual({ motion: 'idle', rate: 1 });
  expect(at(0, true)).toEqual({ motion: 'crouchWalk', rate: 0 });
  expect(at(STILL_SPEED - 1e-6, true, 'crouchWalk')).toEqual({ motion: 'crouchWalk', rate: 0 });
  // At the still speed, the slowest walk: the clamp's floor.
  expect(at(STILL_SPEED)).toEqual({ motion: 'walk', rate: RATE_MIN });
  expect(at(STILL_SPEED, true)).toEqual({ motion: 'crouchWalk', rate: RATE_MIN });

  // The switch is the geometric mean of the natural speeds: there each plays the same factor off its own rate.
  expect(GAIT_SWITCH).toBeCloseTo(Math.sqrt(CLIP_SPEED.walk * CLIP_SPEED.jog), 12);
  expect(GAIT_SWITCH / CLIP_SPEED.walk).toBeCloseTo(CLIP_SPEED.jog / GAIT_SWITCH, 12);
  // From a stand it is the line itself; with its hysteresis a walk goes up past it by GAIT_HYSTERESIS, a jog down under it
  // by as much, so a speed in the band keeps what it played. A crouch is a crouch at any speed.
  const up = GAIT_SWITCH * (1 + GAIT_HYSTERESIS), down = GAIT_SWITCH * (1 - GAIT_HYSTERESIS);
  expect(at(GAIT_SWITCH * 1.0001).motion).toBe('jog');
  expect(at(GAIT_SWITCH * 0.9999).motion).toBe('walk');
  expect(at(up * 2, true, 'jog').motion).toBe('crouchWalk');
  expect(at(GAIT_SWITCH, false, 'walk').motion).toBe('walk');
  expect(at(up * 0.9999, false, 'walk').motion).toBe('walk');
  expect(at(up * 1.0001, false, 'walk').motion).toBe('jog');
  expect(at(GAIT_SWITCH, false, 'jog').motion).toBe('jog');
  expect(at(down * 1.0001, false, 'jog').motion).toBe('jog');
  expect(at(down * 0.9999, false, 'jog').motion).toBe('walk');
  // A speed going up through the band and back down switches once each way, at its edges.
  const seen: PlayerMotion[] = [];
  let last: PlayerMotion = 'walk';
  for (const u of [0.9, 0.97, 1, 1.03, 1.049, 1.051, 1.03, 1, 0.97, 0.951, 0.949, 0.9]) seen.push((last = at(GAIT_SWITCH * u, false, last).motion));
  expect(seen.join(' ')).toBe('walk walk walk walk walk jog jog jog jog jog walk walk');
  // Each stride's rate is speed ÷ its natural speed, clamped to RATE_MIN…RATE_MAX.
  for (const speed of [0.3, 0.4, 0.8, 1.2, 1.6]) expect(at(speed, false, 'walk').rate).toBe(Math.min(RATE_MAX, Math.max(RATE_MIN, speed / CLIP_SPEED.walk)));
  for (const speed of [1.6, 2.5, 4, 5.4, 7, 30]) expect(at(speed, false, 'jog').rate).toBe(Math.min(RATE_MAX, Math.max(RATE_MIN, speed / CLIP_SPEED.jog)));
  for (const speed of [0.3, 1, 1.8, 3]) expect(at(speed, true).rate).toBe(Math.min(RATE_MAX, Math.max(RATE_MIN, speed / CLIP_SPEED.crouchWalk)));
  // It writes the Gait it is handed and returns it.
  const out: Gait = { motion: 'idle', rate: 1 };
  expect(playerGait(SPEEDS.walk, false, 'idle', out)).toBe(out);
  expect(out).toEqual({ motion: 'jog', rate: SPEEDS.walk / CLIP_SPEED.jog });
});

test('setKit builds one dressed figure, hidden until shown, sharing the people\'s body program', () => {
  const fig = new PlayerFigure('woman');
  expect(fig.name).toBe('you');
  expect(fig.ready).toBe(false);
  expect(fig.faces.mesh.parent).toBe(fig); // there from the start, as the people's is, so the kit's compile builds it
  const kit = kitWith([PLAYER_BODY.man, PLAYER_BODY.woman]);
  fig.setKit(kit);
  expect(fig.ready).toBe(true);
  expect(meshCount(fig)).toBe(1);
  expect(rootOf(fig).visible).toBe(false);
  expect(fig.faces.mesh.count).toBe(0);
  expect(drawCost(fig).draws).toBe(0);
  expect(bodyOf(fig).receiveShadow).toBe(true);
  expect(bodyOf(fig).castShadow).toBe(false);

  const people = new PeopleView();
  people.setKit(kit);
  const theirs = people.figure('kit')!.mesh.material as THREE.MeshPhysicalMaterial, ours = materialOf(fig);
  expect(ours).not.toBe(theirs);
  expect(ours.customProgramCacheKey()).toBe(theirs.customProgramCacheKey());
  expect(ours.customProgramCacheKey()).toBe(BODY_PROGRAM);
  const a = compiled(ours), b = compiled(theirs);
  expect(`${a.vertexShader}\n${a.fragmentShader}`).toBe(`${b.vertexShader}\n${b.fragmentShader}`);
  expect(a.uniforms.uAttireMap).toBe(b.uniforms.uAttireMap); // the session's attire set
});

test('a kit without the body leaves it not ready, and setKit after dispose builds nothing', () => {
  const lacking = new PlayerFigure('woman'); lacking.setKit(kitWith(['Casual_Male']));
  expect([lacking.ready, meshCount(lacking)]).toEqual([false, 0]);
  const gone = new PlayerFigure('man'); gone.dispose(); gone.setKit(kitWith(['Casual_Male']));
  expect([gone.ready, meshCount(gone)]).toEqual([false, 0]);
  // Nor without one of its clips.
  for (const m of MOTIONS) {
    const clipless = new PlayerFigure('man'); clipless.setKit(kitWith(['Casual_Male'], [m]));
    expect([clipless.ready, meshCount(clipless)], m).toEqual([false, 0]);
  }
  // Not ready, an update does nothing and throws nothing.
  lacking.update(1, 0, 2, 0, false, true, 1 / 60);
  expect(lacking.faces.mesh.count).toBe(0);
});

test('update places it, turns it by figureYaw, crossfades its motion over FADE, and a crouch held still stops the clip', () => {
  const { fig, kit } = built();
  fig.update(1, 0.3, 2, Math.PI / 2, false, true, 1 / 60);
  const root = rootOf(fig); // the person root setKit added (not the face layer's mesh)
  expect(root.visible).toBe(true);
  expect(root.position.toArray()).toEqual([1, 0.3, 2]);
  expect(root.rotation.y).toBeCloseTo(figureYaw(Math.PI / 2), 9);
  // Its first frame has nothing to measure from: it stands.
  expect(fig.groundSpeed).toBe(0);
  expect(actionOf(fig, kit, 'idle').timeScale).toBe(1);
  const go = walker(fig, 1);

  // Moving at the walk's own speed: the walk, once picked GAIT_HOLD (2) frames running, at rate 1.
  go(CLIP_SPEED.walk);
  const walk = actionOf(fig, kit, 'walk');
  expect(fig.groundSpeed).toBeCloseTo(CLIP_SPEED.walk, 9);
  expect(walk.isRunning()).toBe(false); // picked once: it still stands
  go(CLIP_SPEED.walk);
  expect(walk.timeScale).toBeCloseTo(1, 9);
  expect(walk.time).toBeCloseTo(1 / 60, 9);

  // Into a jog (at its own speed), on its second frame: halfway through FADE both play, at half weight each; after it,
  // the jog alone.
  go(CLIP_SPEED.jog);
  const jog = actionOf(fig, kit, 'jog');
  expect(jog.isRunning()).toBe(false);
  go(CLIP_SPEED.jog);
  go(CLIP_SPEED.jog, FADE / 2 - 1 / 60);
  expect(walk.isRunning()).toBe(true);
  expect(walk.getEffectiveWeight()).toBeCloseTo(0.5, 1);
  expect(jog.getEffectiveWeight()).toBeCloseTo(0.5, 1);
  go(CLIP_SPEED.jog, FADE);
  expect(walk.isRunning() && walk.getEffectiveWeight() > 0).toBe(false);
  expect(jog.getEffectiveWeight()).toBe(1);

  // A crouch held still holds its step; moving on, it steps again (once picked twice), at its own rate at its own speed.
  go(0, 1 / 60, true);
  go(0, 1 / 60, true);
  const crouch = actionOf(fig, kit, 'crouchWalk');
  expect(crouch.timeScale).toBe(0);
  const held = crouch.time;
  go(0, 0.5, true);
  expect(crouch.time).toBe(held);
  go(CLIP_SPEED.crouchWalk, 0.1, true);
  expect(crouch.time).toBe(held); // picked once: still held
  go(CLIP_SPEED.crouchWalk, 0.1, true);
  expect(crouch.timeScale).toBeCloseTo(1, 9);
  expect(crouch.time).toBeCloseTo(held + 0.1, 9);
});

test('its clip\'s rate follows the ground speed it moves at: the walk, the jog, the clamp, a walk into a wall, a jump, a held view', () => {
  for (const body of ['man', 'woman'] as const) {
    const { fig, kit } = built(body), natural = CLIP_SPEED, go = walker(fig);
    const playing = (motion: PlayerMotion) => actionOf(fig, kit, motion);
    go(0); // where it starts: the first frame has nothing to measure from
    // Each speed held two frames (GAIT_HOLD), as a real walk is: within one gait the rate follows at once.
    for (const speed of [0.6, 0.8, 1.2]) {
      go(speed);
      go(speed);
      expect(fig.groundSpeed, `${body} ${speed}`).toBeCloseTo(speed, 9);
      expect(playing('walk').timeScale, `${body} ${speed}`).toBeCloseTo(speed / natural.walk, 9);
    }
    for (const speed of [2, SPEEDS.walk, 5]) {
      go(speed);
      go(speed);
      expect(playing('jog').timeScale, `${body} ${speed}`).toBeCloseTo(speed / natural.jog, 9);
    }
    go(SPEEDS.sprint);
    expect(playing('jog').timeScale).toBe(RATE_MAX);
    // The same speed at another frame rate plays the same.
    go(SPEEDS.walk, 1 / 144);
    expect(playing('jog').timeScale).toBeCloseTo(SPEEDS.walk / natural.jog, 9);
    // Pressing into a wall moves nothing: it stands, however the keys are held.
    go(0);
    go(0);
    expect(fig.groundSpeed).toBe(0);
    expect(playing('idle').timeScale).toBe(1);
    // A jump (a hand-back, a reload) reads past any real gait for its frame, so as none (M2), and changes nothing (R23).
    fig.update(40, 0.3, 2, 0, false, true, 1 / 60);
    expect(fig.groundSpeed).toBe(0);
    expect(gaitOf(fig)).toEqual({ motion: 'idle', rate: 1 });
    fig.update(40, 0.3, 2, 0, false, true, 1 / 60);
    expect(fig.groundSpeed).toBe(0);
    expect(gaitOf(fig)).toEqual({ motion: 'idle', rate: 1 });
    // A held view (dt 0: the pause menu) keeps the speed it read; first person still reads where you go.
    const back = walker(fig, 40);
    back(SPEEDS.slow);
    back(0, 0);
    expect(fig.groundSpeed).toBeCloseTo(SPEEDS.slow, 9);
    fig.update(40.12, 0.3, 2, 0, false, false, 0.1); // 0.1 m on from 40.02
    expect(fig.groundSpeed).toBeCloseTo(1, 9);
  }
});

// ---- R23: a jump plays no step

/** The gait the figure plays (its private `gait`). */
const gaitOf = (fig: PlayerFigure): Gait => ({ ...(fig as unknown as { gait: Gait }).gait });
/** An action's weight in the pose: its effective weight while it runs, else none. */
const weightOf = (a: THREE.AnimationAction | null): number => (a !== null && a.isRunning() ? a.getEffectiveWeight() : 0);
/** The idle's, walk's and jog's weights in the figure's pose. */
function weights(fig: PlayerFigure, kit: CharacterKit): { idle: number; walk: number; jog: number } {
  const of = (m: PlayerMotion) => weightOf(mixerOf(fig).existingAction(kit.clips.get(m)!));
  return { idle: of('idle'), walk: of('walk'), jog: of('jog') };
}
const STANDING = { idle: 1, walk: 0, jog: 0 };

test('a one-frame jump of any size while standing plays no step: on its frame and every frame after, idle alone (R23)', () => {
  for (const hz of [60, 120]) {
    const dt = 1 / hz;
    // Where the body is put, frame by frame: standing a second at 0, then the jumps, a second apart.
    const cases: Record<string, readonly number[]> = {
      'a 10 m jump (a scene cut, a reload)': [10],
      'a 0.4 m cut and back (firstNight\'s cutTo)': [0.4, 0],
      'the 0.05 m hand-back gap': [0.05],
    };
    for (const [name, jumps] of Object.entries(cases)) {
      const { fig, kit } = built();
      const stand = (x: number, frames: number) => {
        for (let k = 0; k < frames; k++) {
          fig.update(x, 0, 0, 0, false, true, dt);
          expect(weights(fig, kit), `${hz} Hz, ${name}, at ${x}, frame ${k}`).toEqual(STANDING);
        }
      };
      stand(0, hz); // the first frame has nothing to measure from: idle from the start
      for (const x of jumps) stand(x, hz); // each jump's frame and the second after it
      expect(fig.groundSpeed).toBe(0);
    }
  }
});

test('a jump while hidden, or while crouched still, plays no step either; the body shown again stands as it was (R23)', () => {
  for (const hz of [60, 120]) {
    const dt = 1 / hz, { fig, kit } = built();
    for (let k = 0; k < 10; k++) fig.update(0, 0, 0, 0, false, true, dt);
    // Hidden (first person, the camera in your head) while put 12 m off, then shown there: its first frame back reads a
    // burst of speed, and it stands.
    fig.update(12, 0, 0, 0, false, false, dt);
    for (let k = 0; k < hz / 2; k++) {
      fig.update(12, 0, 0, 0, false, true, dt);
      expect(weights(fig, kit), `${hz} Hz, shown again, frame ${k}`).toEqual(STANDING);
    }
    // Crouched still: the crouch held where it is through a jump and after it.
    fig.update(12, 0, 0, 0, true, true, dt);
    fig.update(12, 0, 0, 0, true, true, dt);
    const crouch = actionOf(fig, kit, 'crouchWalk'), held = crouch.time;
    expect(crouch.timeScale).toBe(0);
    for (const x of [20, 20, 20, 20.05, 20.05]) {
      fig.update(x, 0, 0, 0, true, true, dt);
      expect([crouch.timeScale, crouch.time], `${hz} Hz, crouched at ${x}`).toEqual([0, held]);
    }
  }
});

test('a one-frame burst of speed while moving does not flip the clip: a jump mid-walk, a long frame, a frame that did not move (R23)', () => {
  for (const hz of [60, 120]) {
    const dt = 1 / hz, { fig, kit } = built();
    let x = 0;
    const move = (speed: number, frameDt = dt, moved = speed * frameDt) => {
      x += moved;
      fig.update(x, 0, 0, 0, false, true, frameDt);
    };
    // Walking (1.2 m/s), settled.
    for (let k = 0; k < hz; k++) move(SPEEDS.slow);
    const walk = actionOf(fig, kit, 'walk'), rate = walk.timeScale;
    expect(gaitOf(fig)).toEqual({ motion: 'walk', rate: expect.closeTo(SPEEDS.slow / CLIP_SPEED.walk, 9) });
    const steady = (what: string) => {
      for (let k = 0; k < hz / 2; k++) {
        move(SPEEDS.slow);
        expect(weights(fig, kit), `${hz} Hz, ${what}, frame ${k}`).toEqual({ idle: 0, walk: 1, jog: 0 });
      }
    };
    // A jump mid-walk (a cut that moves you on): its frame reads 3 m in one frame; the walk goes on at its own rate.
    move(SPEEDS.slow, dt, 3);
    expect(gaitOf(fig)).toEqual({ motion: 'walk', rate });
    expect(weights(fig, kit)).toEqual({ idle: 0, walk: 1, jog: 0 });
    steady('after a jump');
    // A long frame: 0.3 s of walking drawn as one, its dt clamped to 0.1 s, so the speed reads three times too fast.
    move(SPEEDS.slow, 0.1, SPEEDS.slow * 0.3);
    expect(fig.groundSpeed).toBeCloseTo(SPEEDS.slow * 3, 9);
    expect(gaitOf(fig).motion).toBe('walk');
    steady('after a long frame');
    // A frame that did not move (no step of play between two drawn): the walk goes on.
    move(0);
    expect(gaitOf(fig).motion).toBe('walk');
    steady('after a still frame');
    // And jogging (4 m/s): a still frame, or a burst, keeps the jog.
    for (let k = 0; k < hz; k++) move(SPEEDS.walk);
    move(0);
    expect(gaitOf(fig).motion).toBe('jog');
    move(SPEEDS.walk, dt, 5);
    expect(gaitOf(fig).motion).toBe('jog');
    move(SPEEDS.walk);
    expect(gaitOf(fig).motion).toBe('jog');
  }
});

test('a real start and stop play one frame later than the pick: GAIT_HOLD frames, at most two at 60 Hz (R23)', () => {
  expect(GAIT_HOLD).toBe(2);
  for (const [speed, motion] of [[SPEEDS.slow, 'walk'], [SPEEDS.walk, 'jog']] as const) {
    const { fig, kit } = built();
    let x = 0;
    for (let k = 0; k < 30; k++) fig.update(x, 0, 0, 0, false, true, 1 / 60);
    // The start: the first frame that moves picks it; it plays from the second.
    const started: boolean[] = [];
    for (let k = 0; k < 4; k++) {
      x += speed / 60;
      fig.update(x, 0, 0, 0, false, true, 1 / 60);
      started.push(actionOf(fig, kit, motion).isRunning());
    }
    expect(started, motion).toEqual([false, true, true, true]);
    for (let k = 0; k < 30; k++) {
      x += speed / 60;
      fig.update(x, 0, 0, 0, false, true, 1 / 60);
    }
    // The stop: the first still frame picks idle; it fades in from the second.
    const stopped: boolean[] = [];
    for (let k = 0; k < 4; k++) {
      fig.update(x, 0, 0, 0, false, true, 1 / 60);
      stopped.push(gaitOf(fig).motion === 'idle' && actionOf(fig, kit, 'idle').isRunning());
    }
    expect(stopped, motion).toEqual([false, true, true, true]);
  }
});

test('two jumps on consecutive frames (a cut and back on the next) play no step either: a speed past JUMP_SPEED reads as none and counts for nothing (M2)', () => {
  expect(JUMP_SPEED).toBe(2 * CONFIG.PLAYER.sprint);
  for (const hz of [60, 120, 144]) {
    const dt = 1 / hz;
    for (const [name, jumps] of [
      ['the 0.4 m cut and back', [0.4, 0]],
      ['the trailer to the rim and back into the car', [1.6, 0]],
      ['three running', [0.4, 0, 0.4]],
    ] as const) {
      const { fig, kit } = built();
      for (let k = 0; k < hz; k++) fig.update(0, 0, 0, 0, false, true, dt);
      let x = 0;
      for (const to of [...jumps, ...Array<number>(hz).fill(jumps.at(-1)!)]) {
        const moved = Math.abs(to - x);
        x = to;
        fig.update(x, 0, 0, 0, false, true, dt);
        if (moved / dt > JUMP_SPEED) expect(fig.groundSpeed).toBe(0);
        expect(weights(fig, kit), `${hz} Hz, ${name}, at ${x}`).toEqual(STANDING);
      }
    }
    // Walking, two jumps running keep the walk at its rate; a real sprint is never taken for one.
    const { fig, kit } = built();
    let x = 0;
    const walk = (moved: number) => {
      x += moved;
      fig.update(x, 0, 0, 0, false, true, dt);
    };
    for (let k = 0; k < hz; k++) walk(SPEEDS.slow * dt);
    const rate = gaitOf(fig).rate;
    walk(0.4);
    walk(-0.4);
    expect(gaitOf(fig)).toEqual({ motion: 'walk', rate });
    expect(weights(fig, kit)).toEqual({ idle: 0, walk: 1, jog: 0 });
    for (let k = 0; k < hz; k++) walk(SPEEDS.sprint * dt);
    expect(fig.groundSpeed).toBeCloseTo(SPEEDS.sprint, 9);
    expect(gaitOf(fig).motion).toBe('jog');
  }
});

test('shown again after it was hidden, the body plays what its speed says from the first frame, with no crossfade out of a stale clip (M3)', () => {
  for (const hz of [60, 120]) {
    const dt = 1 / hz;
    // Hidden mid-jog (first person, the camera in your head), shown standing: idle alone from the first frame shown.
    {
      const { fig, kit } = built();
      let x = 0;
      for (let k = 0; k < hz; k++) fig.update((x += SPEEDS.walk * dt), 0, 0, 0, false, true, dt);
      expect(weights(fig, kit)).toEqual({ idle: 0, walk: 0, jog: 1 });
      fig.update((x += SPEEDS.walk * dt), 0, 0, 0, false, false, dt); // hidden, still jogging
      for (let k = 0; k < 5; k++) fig.update(x, 0, 0, 0, false, false, dt); // hidden, stopped
      for (let k = 0; k < hz / 2; k++) {
        fig.update(x, 0, 0, 0, false, true, dt);
        expect(weights(fig, kit), `${hz} Hz, shown standing, frame ${k}`).toEqual(STANDING);
      }
    }
    // Hidden standing, shown walking: the walk at its rate from the first frame shown, at full weight.
    {
      const { fig, kit } = built();
      for (let k = 0; k < hz; k++) fig.update(0, 0, 0, 0, false, true, dt);
      let x = 0;
      for (let k = 0; k < 10; k++) fig.update((x += SPEEDS.slow * dt), 0, 0, 0, false, false, dt);
      fig.update((x += SPEEDS.slow * dt), 0, 0, 0, false, true, dt);
      expect(gaitOf(fig)).toEqual({ motion: 'walk', rate: expect.closeTo(SPEEDS.slow / CLIP_SPEED.walk, 9) });
      expect(weights(fig, kit)).toEqual({ idle: 0, walk: 1, jog: 0 });
      expect(actionOf(fig, kit, 'walk').timeScale).toBeCloseTo(SPEEDS.slow / CLIP_SPEED.walk, 9);
    }
    // Hidden halfway through a crossfade (jog to idle), shown standing: idle alone, the fade not finished on screen.
    {
      const { fig, kit } = built();
      let x = 0;
      for (let k = 0; k < hz; k++) fig.update((x += SPEEDS.walk * dt), 0, 0, 0, false, true, dt);
      for (let k = 0; k < GAIT_HOLD + 2; k++) fig.update(x, 0, 0, 0, false, true, dt);
      expect(weights(fig, kit).jog).toBeGreaterThan(0); // fading out
      fig.update(x, 0, 0, 0, false, false, dt);
      fig.update(x, 0, 0, 0, false, true, dt);
      expect(weights(fig, kit)).toEqual(STANDING);
    }
    // The first frame it is ever shown, moving: in its gait at once (a run continued walking in third person).
    {
      const { fig, kit } = built();
      fig.update(0, 0, 0, 0, false, false, dt);
      fig.update(SPEEDS.walk * dt, 0, 0, 0, false, true, dt);
      expect(weights(fig, kit)).toEqual({ idle: 0, walk: 0, jog: 1 });
    }
  }
});

/** firstNight's anchors: you at the spawn, each of the three a few metres off, as a run might have them. */
const NIGHT_ANCHORS: AnchorCtx = {
  player: { ...SPAWN },
  npc: (id) => ({ x: SPAWN.x + (id === 'mara' ? -3 : id === 'kit' ? 3 : 0), z: SPAWN.z - 4, yaw: 0 }),
  place: (p, slot) => placeSpot(p, slot),
  site: {},
};

test('firstNight in third person: you stand through the scream and its cuts (0.4 m to the side and back), and play no step at any frame rate (R23)', () => {
  const night = sceneFor('firstNight');
  for (const hz of [60, 120, 144]) {
    const { fig, kit } = built();
    let jumps = 0, last = sceneFrame(night, 0, NIGHT_ANCHORS).you;
    for (let f = 0; f <= Math.ceil(night.length * hz); f++) {
      const you = sceneFrame(night, f / hz, NIGHT_ANCHORS).you;
      if (Math.hypot(you.x - last.x, you.z - last.z) > 0.1) jumps++;
      last = you;
      fig.update(you.x, you.y, you.z, you.yaw, false, true, 1 / hz);
      expect(weights(fig, kit), `${hz} Hz, frame ${f}`).toEqual(STANDING);
    }
    expect(jumps, `${hz} Hz`).toBe(2); // the cut to the side, and back
  }
});

test('shown false hides the body and its face', () => {
  const { fig, kit } = built();
  tell(fig, HIGH);
  for (let t = 0; t <= DEPTH_WAIT_S + 0.1; t += 0.1) step(fig, 0.1);
  expect(drawCost(fig)).toMatchObject({ draws: 2, casting: 1 }); // shown: the body, casting, and its face
  const time = actionOf(fig, kit, 'idle').time;
  step(fig, 0.1, false);
  expect(rootOf(fig).visible).toBe(false);
  expect(fig.faces.mesh.count).toBe(0);
  expect(fig.faces.mesh.visible).toBe(false);
  // First person costs nothing: three passes both the colour pass and the shadow map by, and the clip is not stepped.
  expect(drawCost(fig)).toMatchObject({ draws: 0, casting: 0 });
  expect(actionOf(fig, kit, 'idle').time).toBe(time);
  step(fig, 0.1);
  expect(rootOf(fig).visible).toBe(true);
  expect(fig.faces.mesh.count).toBe(1);
});

test('shown, its face is drawn on its face layer and the model\'s own face is folded away', () => {
  const { fig } = built('woman');
  step(fig);
  expect(fig.faces.mesh.count).toBe(1);
  expect(fig.faces.mesh.visible).toBe(true);
  const fade = fig.faces.mesh.geometry.getAttribute('aBlinkFade') as THREE.InstancedBufferAttribute;
  expect(fade.getY(0)).toBe(1);
  expect(compiled(materialOf(fig)).uniforms.uFaceHidden.value).toBe(1);
  // At its head as posed this frame: the instance follows the figure (a held view, dt 0, so only the place changes).
  const at = (x: number): number => {
    fig.update(x, 0, 0, 0, false, true, 0);
    return new THREE.Matrix4().fromArray(fig.faces.mesh.instanceMatrix.array).elements[12];
  };
  expect(at(5) - at(0)).toBeCloseTo(5, 6);
});

test('it casts on High once its depth is warm, as people do, and never on Low', () => {
  const { fig } = built();
  tell(fig, HIGH);
  step(fig);
  expect(bodyOf(fig).castShadow).toBe(false); // not warmed, and the wait not out
  let waited = 1 / 60;
  while (waited < DEPTH_WAIT_S) {
    step(fig, 0.25);
    waited += 0.25;
    expect(bodyOf(fig).castShadow, `${waited} s`).toBe(waited >= DEPTH_WAIT_S); // cast once the wait runs out
  }
  tell(fig, LOW);
  step(fig);
  expect(bodyOf(fig).castShadow).toBe(false);
  for (let k = 0; k < 20; k++) step(fig, 0.25);
  expect(bodyOf(fig).castShadow).toBe(false);

  // The wait starts again when the kit comes: one landing long after the switch up waits as after it.
  const late = new PlayerFigure('man');
  tell(late, HIGH);
  for (let k = 0; k < 20; k++) late.update(0, 0, 0, 0, false, false, 0.25); // first person, no kit yet
  late.setKit(kitWith([PLAYER_BODY.man]));
  step(late);
  expect(bodyOf(late).castShadow).toBe(false);

  // The shadow warm builds its depth on High alone (castsInTurn by the tier told), and then it casts at once.
  const low = built().fig, high = built().fig;
  tell(low, LOW);
  const a = lit(low);
  expect(new ShadowWarm().warm(warmRenderer(), a.scene, a.camera)).toBe(false);
  tell(high, HIGH);
  const b = lit(high);
  expect(new ShadowWarm().warm(warmRenderer(), b.scene, b.camera)).toBe(true);
  step(high);
  expect(bodyOf(high).castShadow).toBe(true);
});

test('update allocates nothing', () => {
  const { fig } = built();
  tell(fig, HIGH);
  step(fig); // first sight
  const held = [fig.faces.mesh.instanceMatrix.array, fig.faces.mesh.geometry.getAttribute('aBlinkFade').array];
  const spies = [
    vi.spyOn(THREE.Matrix4.prototype, 'clone'), vi.spyOn(THREE.Color.prototype, 'clone'), vi.spyOn(THREE.Vector3.prototype, 'clone'),
    vi.spyOn(THREE.Quaternion.prototype, 'clone'), vi.spyOn(Math, 'random'),
  ];
  // Through every gait: standing, walking, jogging, the clamp, and crouched, held and stepping.
  const speeds = [0, 1, 3, 9, 0, 1.8], gaits = new Set<PlayerMotion>();
  let x = 0;
  for (let k = 0; k < 120; k++) {
    x += speeds[Math.floor(k / 20)] / 60;
    fig.update(x, 0, 0, k * 0.1, k >= 80, k % 7 !== 0, 1 / 60);
    gaits.add((fig as unknown as { gait: Gait }).gait.motion);
  }
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect([...gaits].sort()).toEqual(['crouchWalk', 'idle', 'jog', 'walk']);
  expect(fig.faces.mesh.instanceMatrix.array).toBe(held[0]);
  expect(fig.faces.mesh.geometry.getAttribute('aBlinkFade').array).toBe(held[1]);

  // What it does itself, and the shared figure code it calls each frame (render/figure/person's fadeInto and putFace):
  // nothing made between their per-call markers, by `new`, a literal, a closure or a copy.
  const own = ['update(', 'setMotion(', 'cutTo(', 'figureYaw(', 'applyProportions(', 'castsOn(', 'blinkAmount(', 'fadeInto(', 'putFace(', 'playerGait(', 'choose(', 'gaitKind('];
  for (const [path, names, region] of [
    ['src/render/playerFigure.ts', own, ''],
    ['src/render/playerFigure.ts', ['function playerGait(', 'function strideRate(', 'function gaitKind('], ' (the gait)'],
    ['src/render/figure/person.ts', ['function fadeInto(', 'function putFace(', '.crossFadeTo(', 'updateWorldMatrix(', '.put('], ''],
  ] as const) {
    const code = perCall(path, region);
    for (const name of names) expect(code, `${path}: ${name}`).toContain(name);
    expect(code, path).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|clone|clipAction)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
    expect(code, path).not.toMatch(/\breturn\s*[[{]/);
    expect(code, path).not.toMatch(/[=(,:?]\s*\[/);
    expect(code, path).not.toMatch(/[=(,:?]\s*\{/);
    expect(code, path).not.toMatch(/\b(?:of|in)\s*[[{]/);
  }
});

test('the player and the people are built, faded and faced by the same code (render/figure/person), so a fix to one reaches both', () => {
  // Each source, comments out.
  const bare = (path: string): string => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const path of ['src/render/people.ts', 'src/render/playerFigure.ts']) {
    const code = bare(path);
    for (const shared of ['buildFigure(', 'fadeInto(', 'putFace(']) expect(code, `${path} calls ${shared}`).toContain(shared);
    // What buildFigure, fadeInto and putFace do is done there alone.
    for (const own of ['makePerson(', 'dressPerson(', 'castsInTurn(', 'proportionBones(', 'faceAnchor(', 'faceLook(', '.crossFadeTo(', '.put(']) {
      expect(code, `${path} calls ${own} itself`).not.toContain(own);
    }
  }
});

test('its head and fists take the people\'s proportions after every mixer step, as a near person\'s do', () => {
  const kit: CharacterKit = { ...kitWith([PLAYER_BODY.man]), clips: new Map(MOTIONS.map((m) => [m, riggedClip(m)])) };
  const fig = new PlayerFigure('man');
  fig.setKit(kit);
  const scales = (): number[] => RIG_BONES.map((b) => rootOf(fig).getObjectByName(b)!.scale.x);
  expect(scales()).toEqual([1, 1, 1]); // not yet posed
  const mixer = mixerOf(fig), stepMixer = mixer.update.bind(mixer);
  let stepped = 0;
  vi.spyOn(mixer, 'update').mockImplementation((dt: number) => {
    const out = stepMixer(dt);
    for (const x of scales()) expect(x).toBeGreaterThanOrEqual(1); // the clip has just set them, as a pack clip may
    stepped++;
    return out;
  });
  const people = new PeopleView();
  people.setKit({ ...kit, bodies: new Map([['Casual_Male', kit.bodies.get('Casual_Male')!]]) });
  people.update([{ id: 'ivo', x: 0, z: -3, yaw: 0, gait: 'still', activity: 'idle', place: 'campfire', onStage: true }], new THREE.PerspectiveCamera(), 1 / 60, 'high');
  const theirs = RIG_BONES.map((b) => people.figure('ivo')!.root.getObjectByName(b)!.scale.x);
  const speeds = [0, 1, 4, 1];
  let x = 0;
  for (let k = 0; k < 30; k++) {
    x += speeds[k % speeds.length] / 60;
    // Crouched now and then, never on the first frame: shown first, the body cuts straight to its gait (M3), and a crouch
    // held still freezes its clip, which three then leaves unwritten (the same pose), so the check above would not hold.
    fig.update(x, 0, 0, 0, k % 5 === 1, true, 1 / 60);
    expect(scales()).toEqual([PROPORTIONS.head, PROPORTIONS.fist, PROPORTIONS.fist]);
  }
  expect(stepped).toBe(30);
  expect(scales()).toEqual(theirs); // what a near person of the same body has
});

test('dispose frees the body, its material and the face layer, and leaves the kit whole', () => {
  const { fig, kit } = built();
  step(fig);
  const material = materialOf(fig), template = kit.bodies.get('Casual_Male')!.mesh.geometry;
  let freedMaterial = 0, freedFaces = 0, freedTemplate = 0;
  material.addEventListener('dispose', () => freedMaterial++);
  (fig.faces.mesh.material as THREE.Material).addEventListener('dispose', () => freedFaces++);
  template.addEventListener('dispose', () => freedTemplate++);
  fig.dispose();
  expect([fig.ready, fig.children.length]).toEqual([false, 0]);
  expect([freedMaterial, freedFaces, freedTemplate]).toEqual([1, 1, 0]);
  expect(template.getAttribute('position')).toBeDefined();
});
