import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { SoundPos } from '../../src/audio/audio';
import { Soundscape, windLevel, type Mover, type SoundFrame } from '../../src/audio/soundscape';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE } from '../../src/core/grid';
import { newHusk, type Husk, type HuskMode } from '../../src/core/husk';
import type { Vault } from '../../src/core/vaults';
import type { BoxSource } from '../../src/game/collision';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';
import { surfaceAt, type Surface } from '../../src/render/base/pure/surface';
import { prepareBody, type Motion } from '../../src/render/characters';
import { FootRing } from '../../src/render/footfall';
import { PLAYER_BODY, PlayerFigure } from '../../src/render/playerFigure';
import { synthBody } from '../render/synthBody';

const DT = 1 / 60;
const A = CONFIG.AUDIO;
const NO_BOXES: BoxSource = () => [];
const NO_FEET = new FootRing();
const DAY: TimePoint = { day: 1, phase: 'day', t: 30 };
const NIGHT: TimePoint = { day: 1, phase: 'night', t: 30 };

/**
 * Records every call the soundscape makes, stamped with the test's clock. A step (AudioEngine.step) is logged as the
 * footstep it plays before its ground's takes decode, with the args footstep would get (at a run, then the volume if one
 * is given), and its ground and place beside them: the first-person cadence reads the same as it always has.
 */
class Recorder {
  now = 0;
  readonly calls: { t: number; name: string; args: unknown[]; surface?: Surface; at?: SoundPos | null }[] = [];
  footstep(sprint: boolean, volume?: number) { if (volume === undefined) this.log('footstep', sprint); else this.log('footstep', sprint, volume); }
  step(surface: Surface, at: SoundPos | null, run: boolean, volume?: number) {
    this.calls.push({ t: this.now, name: 'footstep', args: volume === undefined ? [run] : [run, volume], surface, at: at && { x: at.x, z: at.z } });
  }
  grindStart(id: number, pos: SoundPos, ratchet?: boolean) { this.log('grindStart', id, { x: pos.x, z: pos.z }, ratchet); }
  grindStop(id: number) { this.log('grindStop', id); }
  heartbeat(bpm: number) { this.log('heartbeat', bpm); }
  huskClick(pos: SoundPos) { this.log('huskClick', { x: pos.x, z: pos.z }); }
  sniff(pos: SoundPos) { this.log('sniff', { x: pos.x, z: pos.z }); }
  breathStart(id: number, pos: SoundPos) { this.log('breathStart', id, { x: pos.x, z: pos.z }); }
  breathStop(id: number) { this.log('breathStop', id); }
  wind(level: number) { this.log('wind', level); }
  setListener(x: number, z: number, yaw: number) { this.log('setListener', x, z, yaw); }
  silence() { this.log('silence'); }
  of(name: string) { return this.calls.filter((c) => c.name === name); }
  last(name: string) { return this.of(name).at(-1); }
  private log(name: string, ...args: unknown[]) { this.calls.push({ t: this.now, name, args }); }
}

function setup() {
  const rec = new Recorder();
  const scape = new Soundscape(rec);
  const player = newPlayer(YARD_CENTRE);
  const base: SoundFrame = { dt: DT, tp: DAY, player, hidden: false, silentSteps: false, husks: [], movers: [], view: 'first', feet: new FootRing() };
  /** Runs `seconds` of frames; `each` may change the frame or move things before each update. */
  const run = (seconds: number, over: Partial<SoundFrame> = {}, each?: (f: SoundFrame) => void) => {
    const f = { ...base, ...over };
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      each?.(f);
      scape.update(f);
      rec.now += DT;
    }
  };
  return { rec, scape, player, run };
}

const walk = (p: PlayerState, sprint = false) => stepPlayer(p, { forward: 1, strafe: 0, sprint, lookDX: 0, lookDY: 0, crouch: false }, NO_BOXES, DT);
const gaps = (ts: number[]) => ts.slice(1).map((t, i) => t - ts[i]);

const husk = (id: number, x: number, z: number, mode: HuskMode = 'patrol'): Husk => Object.assign(newHusk(id, YARD_CENTRE), { x, z, mode });
const mover = (id: number, x: number, z: number): Mover => ({ id, x, z });
/** A vault that opens every `period`th night; only its rota matters to the soundscape. */
const vault = (period: number): Vault => ({ cell: 0, door: 0, sector: 0, period });

// ---- footsteps ----

test('footsteps fall every 0.5 s walking and every 0.33 s sprinting', () => {
  for (const [sprint, every] of [[false, A.stepWalk], [true, A.stepSprint]] as const) {
    const { rec, player, run } = setup();
    run(3, {}, () => walk(player, sprint));
    const steps = rec.of('footstep');
    expect(steps.length).toBeGreaterThanOrEqual(Math.floor(3 / every));
    steps.forEach((s) => expect(s.args).toEqual([sprint]));
    gaps(steps.map((s) => s.t)).forEach((g) => expect(Math.abs(g - every)).toBeLessThanOrEqual(DT + 1e-9));
  }
  expect([A.stepWalk, A.stepSprint]).toEqual([0.5, 0.33]);
});

test('crouched steps fall stepInterval times further apart, at stepVolume', () => {
  const C = CONFIG.CROUCH;
  const { rec, player, run } = setup();
  player.crouched = true;
  run(4, {}, () => walk(player));
  const steps = rec.of('footstep');
  const every = A.stepWalk * C.stepInterval;
  expect(steps.length).toBeGreaterThanOrEqual(Math.floor(4 / every));
  steps.forEach((s) => expect(s.args).toEqual([false, C.stepVolume]));
  gaps(steps.map((s) => s.t)).forEach((g) => expect(Math.abs(g - every)).toBeLessThanOrEqual(DT + 1e-9));
  // Shift stands them up: full-volume sprint steps again.
  run(1, {}, () => walk(player, true));
  expect(player.crouched).toBe(false);
  expect(rec.last('footstep')!.args).toEqual([true]);
});

test('sprint held with no stamina left keeps the walking cadence, also once the bar refills (I1)', () => {
  const { rec, player, run } = setup();
  player.stamina = 0;
  run(12, {}, () => walk(player, true)); // stamina comes back after the 1 s regen delay; Shift is never let go
  const steps = rec.of('footstep');
  expect(steps.length).toBeGreaterThanOrEqual(Math.floor(12 / A.stepWalk));
  steps.forEach((s) => expect(s.args[0]).toBe(false));
  gaps(steps.map((s) => s.t)).forEach((g) => expect(g).toBeCloseTo(A.stepWalk, 1));
  expect(player.stamina).toBeGreaterThan(0.9);
});

test('no footsteps while hidden, while steps are silenced (blackout, door opening), standing still or teleported', () => {
  for (const over of [{ hidden: true }, { silentSteps: true }]) {
    const { rec, player, run } = setup();
    run(2, over, () => walk(player));
    expect(rec.of('footstep')).toHaveLength(0);
  }
  const { rec, player, run } = setup();
  run(2);
  run(0.1, {}, () => (player.x += 10)); // a wake in the Yard or stepping out of a hide spot moves the player at once
  expect(rec.of('footstep')).toHaveLength(0);
});

test('in third person with the body shown, steps fall on the feet, not the timer', () => {
  const { rec, player, run } = setup();
  const feet = new FootRing();
  // Walking with your body shown and no foot down: no step at all, whatever the timer would say.
  run(2, { view: 'third', feet }, () => walk(player));
  expect(rec.of('footstep')).toHaveLength(0);
  // Each of your touch-downs (who −1) is a step, on the listener, at a run as the stride was; the people's (who ≥ 0) are
  // not yours to hear (base life's).
  let frame = 0;
  run(1, { view: 'third', feet }, () => {
    walk(player);
    feet.clear();
    if (frame % 15 === 0) feet.push(player.x - 0.1, player.z, frame % 30 === 0, -1);
    if (frame % 10 === 0) feet.push(player.x + 3, player.z, false, 4);
    frame++;
  });
  const steps = rec.of('footstep');
  expect(steps).toHaveLength(4);
  expect(steps.map((s) => s.args)).toEqual([[true], [false], [true], [false]]);
  for (const s of steps) expect(s.at).toBeNull();
  // Crouched, soft (CROUCH.stepVolume); hidden or with steps silenced (a blackout, the door opening), none.
  const one = (over: Partial<SoundFrame>, crouched = false) => {
    const r = setup();
    r.player.crouched = crouched;
    const ring = new FootRing();
    ring.push(r.player.x, r.player.z, false, -1);
    r.run(DT, { view: 'third', feet: ring, ...over });
    return r.rec.of('footstep');
  };
  expect(one({}, true).map((s) => s.args)).toEqual([[false, CONFIG.CROUCH.stepVolume]]);
  expect(one({ hidden: true })).toHaveLength(0);
  expect(one({ silentSteps: true })).toHaveLength(0);
  // First person again: the timer's steps, on its 0.5 s, with the feet left unheard.
  const before = rec.of('footstep').length;
  run(2, { view: 'first', feet }, () => {
    walk(player);
    feet.clear();
    feet.push(player.x, player.z, false, -1);
  });
  const timed = rec.of('footstep').slice(before);
  expect(timed.length).toBeGreaterThanOrEqual(Math.floor(2 / A.stepWalk));
  expect(timed.length).toBeLessThanOrEqual(Math.ceil(2 / A.stepWalk) + 1);
  gaps(timed.map((s) => s.t)).forEach((g) => expect(Math.abs(g - A.stepWalk)).toBeLessThanOrEqual(DT + 1e-9));
});

test('in third person your walk at its real speed (the jog clip) is a walking step, a sprint a running one, as in first person (R33)', () => {
  // Your figure following you as Game draws it, its feet given your sprint (PlayerState.noisy), heard by the soundscape.
  const fig = new PlayerFigure('man');
  fig.setKit({
    bodies: new Map([[PLAYER_BODY.man, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))]]),
    clips: new Map((['idle', 'walk', 'jog', 'crouchWalk'] as const).map((m): [Motion, THREE.AnimationClip] => [m, new THREE.AnimationClip(m, 1, [new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, 1], [0, 1])])])),
  });
  for (const sprint of [false, true]) {
    const { rec, player, run } = setup();
    const feet = new FootRing();
    run(3, { view: 'third', feet }, () => {
      walk(player, sprint);
      feet.clear();
      fig.update(player.x, 0, player.z, player.yaw, false, true, DT);
      fig.feet(feet, player.noisy);
    });
    expect(player.noisy).toBe(sprint);
    const steps = rec.of('footstep');
    expect(steps.length, `sprint ${sprint}`).toBeGreaterThan(4);
    for (const s of steps) expect(s.args, `sprint ${sprint}`).toEqual([sprint]); // a walk's step is the quieter one
  }
});

test('the surface is the one under the player', () => {
  // First person: each step of the timer on the ground you stand on (render/base/pure/surface's known points), walking
  // to and fro on the spot at a walk.
  for (const [x, z, ground] of [[100, 0, 'stone'], [26, -34, 'soil'], [0, 30, 'dirt'], [0, 0, 'plank'], [10000, 0, 'grass']] as const) {
    expect(surfaceAt(x, z)).toBe(ground);
    const { rec, player, run } = setup();
    let k = 0;
    run(1.5, {}, () => {
      player.x = x + (k++ % 2) * 1.6 * DT;
      player.z = z;
    });
    const steps = rec.of('footstep');
    expect(steps.length, ground).toBeGreaterThanOrEqual(2);
    for (const s of steps) expect([s.surface, s.at], ground).toEqual([ground, null]);
  }
  // Third person: each on the ground under the foot that came down.
  const { rec, player, run } = setup();
  player.x = 0;
  player.z = 0;
  const feet = new FootRing();
  feet.push(100, 0, false, -1);
  feet.push(26, -34, true, -1);
  run(DT, { view: 'third', feet });
  expect(rec.of('footstep').map((s) => [s.surface, s.args])).toEqual([['stone', [false]], ['soil', [true]]]);
});

// ---- Husk breathing (M10) ----

/** The ids holding a breath voice after the calls so far. */
const breathing = (rec: Recorder): number[] => {
  const on = new Set<number>();
  for (const c of rec.calls) {
    if (c.name === 'breathStart') on.add(c.args[0] as number);
    if (c.name === 'breathStop') on.delete(c.args[0] as number);
  }
  return [...on].sort((a, b) => a - b);
};

test('the 3 nearest Husks within 15 m breathe, from where they stand; one farther never does', () => {
  expect([A.breathVoices, A.breathRange]).toEqual([3, 15]);
  const { rec, run } = setup();
  const husks = [husk(0, 4, 0), husk(1, 0, -9), husk(2, 14, 0), husk(3, 0, 6), husk(4, 16, 0), husk(5, -30, 0)];
  run(1, { tp: NIGHT, husks });
  expect(breathing(rec)).toEqual([0, 1, 3]);
  expect(rec.of('breathStart').find((c) => c.args[0] === 3)!.args[1]).toEqual({ x: 0, z: 6 });
  expect(rec.of('breathStart').some((c) => c.args[0] === 4 || c.args[0] === 5)).toBe(false);
});

test('a Husk walking off past 15 m loses its voice at the next re-pick, and the voice follows one still near', () => {
  const { rec, run } = setup();
  const near = husk(0, 5, 0), leaving = husk(1, 10, 0);
  run(0.5, { tp: NIGHT, husks: [near, leaving] });
  expect(breathing(rec)).toEqual([0, 1]);
  leaving.x = 20;
  near.x = 7;
  run(A.breathRepick + 2 * DT, { tp: NIGHT, husks: [near, leaving] });
  expect(breathing(rec)).toEqual([0]);
  expect(rec.last('breathStart')!.args).toEqual([0, { x: 7, z: 0 }]);
  run(0.5, { tp: NIGHT, husks: [] }); // dawn: the Husks are gone
  expect(breathing(rec)).toEqual([]);
});

test('breath voices are re-picked about 4 times a second, not every frame', () => {
  const { rec, run } = setup();
  run(1, { tp: NIGHT, husks: [husk(0, 3, 3)] });
  const starts = rec.of('breathStart').length;
  expect(starts).toBeGreaterThanOrEqual(3);
  expect(starts).toBeLessThanOrEqual(5);
});

// ---- the heartbeat ----

test('the heartbeat plays at night while hidden or with a Husk within 20 m, and is silent otherwise', () => {
  const bpm = (over: Partial<SoundFrame>) => {
    const { rec, run } = setup();
    run(DT, over);
    return rec.last('heartbeat')!.args[0];
  };
  expect(bpm({ tp: NIGHT, hidden: true })).toBe(60); // hidden with no Husk near
  expect(bpm({ tp: NIGHT, husks: [husk(0, 11.5, 0)] })).toBeCloseTo(100);
  expect(bpm({ tp: NIGHT, hidden: true, husks: [husk(0, 30, 0), husk(1, 0, -3)] })).toBe(140);
  expect(bpm({ tp: NIGHT, husks: [husk(0, 20, 0)] })).toBe(60);
  expect(bpm({ tp: NIGHT, husks: [husk(0, 20.5, 0)] })).toBe(0);
  expect(bpm({ tp: NIGHT })).toBe(0);
  expect(bpm({ tp: DAY, hidden: true })).toBe(0);
  expect(bpm({ tp: { day: 1, phase: 'dusk', t: 10 }, hidden: true })).toBe(0);
});

// ---- the Husks ----

test('each Husk clicks every 1–3 s, from where it stands', () => {
  const { rec, run } = setup();
  const husks = [husk(0, 5, 5), husk(1, -8, 2), husk(2, 0, -30)];
  run(40, { tp: NIGHT, husks });
  for (const h of husks) {
    const clicks = rec.of('huskClick').filter((c) => (c.args[0] as SoundPos).x === h.x);
    expect(clicks.length).toBeGreaterThanOrEqual(40 / A.clickMax - 1);
    clicks.forEach((c) => expect(c.args[0]).toEqual({ x: h.x, z: h.z }));
    gaps(clicks.map((c) => c.t)).forEach((g) => {
      expect(g).toBeGreaterThanOrEqual(A.clickMin - DT);
      expect(g).toBeLessThanOrEqual(A.clickMax + DT);
    });
  }
  expect([A.clickMin, A.clickMax]).toEqual([1, 3]);
});

test('a sniff sounds once each time a Husk enters sniff', () => {
  const { rec, run } = setup();
  const h = husk(3, 6, -2, 'search');
  run(0.5, { tp: NIGHT, husks: [h] });
  expect(rec.of('sniff')).toHaveLength(0);
  h.mode = 'sniff';
  run(2, { tp: NIGHT, husks: [h] });
  expect(rec.of('sniff').map((c) => c.args[0])).toEqual([{ x: 6, z: -2 }]);
  h.mode = 'search';
  run(0.5, { tp: NIGHT, husks: [h] });
  h.mode = 'sniff';
  run(0.5, { tp: NIGHT, husks: [h] });
  expect(rec.of('sniff')).toHaveLength(2);
});

// ---- grinding walls ----

/** The ids grinding after replaying every grindStart and grindStop, checking the cap after each call. */
function grinding(rec: Recorder): Set<number> {
  const on = new Set<number>();
  for (const c of rec.calls) {
    if (c.name === 'grindStart') on.add(c.args[0] as number);
    if (c.name === 'grindStop') on.delete(c.args[0] as number);
    expect(on.size).toBeLessThanOrEqual(A.grindVoices);
  }
  return on;
}

test('at most 6 grind voices, on the nearest moving pieces, starting as the pieces start', () => {
  const { rec, run } = setup();
  // Ids 1..10 stand 1..10 m from the player, listed farthest first.
  const movers = Array.from({ length: 10 }, (_, i) => mover(10 - i, 10 - i, 0));
  run(DT, { movers });
  expect([...grinding(rec)].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(rec.of('grindStart').find((c) => c.args[0] === 4)!.args[1]).toEqual({ x: 4, z: 0 });
  expect(A.grindVoices).toBe(6);
  // The wave ends part-way through a re-pick wait; the next wave still grinds from its first frame.
  run(0.1, { movers: [] });
  expect(grinding(rec).size).toBe(0);
  const startAt = rec.now;
  run(DT, { movers: [mover(42, 3, 3)] });
  expect(rec.last('grindStart')).toMatchObject({ t: startAt, args: [42, { x: 3, z: 3 }, false] });
});

test('a piece stops grinding the frame it stops moving; the pick is redone about 4 times a second', () => {
  const { rec, run } = setup();
  const movers = Array.from({ length: 10 }, (_, i) => mover(i + 1, i + 1, 0));
  run(0.1, { movers });
  // Piece 2 comes to rest: its voice stops at once.
  const stopAt = rec.now;
  run(DT, { movers: movers.filter((m) => m.id !== 2) });
  expect(rec.of('grindStop').map((c) => [c.args[0], c.t])).toEqual([[2, stopAt]]);
  // Within a re-pick the freed voice goes to the next nearest, piece 7, and a new piece closer than all the rest
  // takes over the farthest voice.
  const rest = [mover(99, 0.5, 0), ...movers.filter((m) => m.id !== 2)];
  run(A.grindRepick + DT, { movers: rest });
  expect([...grinding(rec)].sort((a, b) => a - b)).toEqual([1, 3, 4, 5, 6, 99]);
  run(A.grindRepick + DT, { movers: rest.filter((m) => m.id !== 99) });
  expect([...grinding(rec)].sort((a, b) => a - b)).toEqual([1, 3, 4, 5, 6, 7]);
  // Everything at rest: every voice stops.
  run(DT, { movers: [] });
  expect(grinding(rec).size).toBe(0);
  expect(A.grindRepick).toBe(0.25);
});

test('a grinding piece that slides has its voice moved with it at the next re-pick', () => {
  const { rec, run } = setup();
  const m = { id: 5, x: 4, z: 0 }; // a moving piece is its own position, updated in place as it slides
  run(0.1, { movers: [m] });
  m.x = 6;
  run(A.grindRepick + DT, { movers: [m] });
  const [id, pos, ratchet] = rec.last('grindStart')!.args;
  expect([id, ratchet]).toEqual([5, false]);
  expect(pos).toMatchObject({ x: 6, z: 0 });
});

// ---- R17: a vault door grinding through its warning ----

const VAULT_WARN_FROM = CONFIG.WAVE_TIMES[2] - CONFIG.VAULT_WARN; // 98: the vaultWarn event
const VAULT_SHUT_AT = CONFIG.WAVE_TIMES[2] + CONFIG.VAULT_DOOR_TIME; // 116: the vaultClosed event

/** Runs night `day` from t0 to t1 frame by frame, tracking which ids hold a voice after each frame. */
function nightRun(scape: Soundscape, rec: Recorder, day: number, t0: number, t1: number, movers: readonly Mover[]) {
  const player = newPlayer(YARD_CENTRE);
  const on = new Set<number>();
  const frames: { t: number; on: number[] }[] = [];
  let seen = 0;
  for (let t = t0; t < t1; t += DT) {
    rec.now = t;
    scape.update({ dt: DT, tp: { day, phase: 'night', t }, player, hidden: false, silentSteps: false, husks: [], movers, view: 'first', feet: NO_FEET });
    for (; seen < rec.calls.length; seen++) {
      const c = rec.calls[seen];
      if (c.name === 'grindStart') on.add(c.args[0] as number);
      if (c.name === 'grindStop') on.delete(c.args[0] as number);
      expect(on.size).toBeLessThanOrEqual(A.grindVoices);
    }
    frames.push({ t, on: [...on].sort((a, b) => a - b) });
  }
  return frames;
}

test('R17: a warning vault door grinds from vaultWarn to vaultClosed, never dropped for nearer wave pieces', () => {
  const rec = new Recorder();
  const door: Mover = { id: 500, x: 40, z: 0 }; // farther than every wave piece
  const scape = new Soundscape(rec, [{ vault: vault(2), door }]);
  const wave = Array.from({ length: 8 }, (_, i) => mover(i + 1, i + 1, 0)); // 8 nearer pieces moving all along
  const frames = nightRun(scape, rec, 2, 90, 120, wave);
  const withDoor = frames.filter((f) => f.on.includes(500));
  expect(withDoor[0].t).toBeGreaterThanOrEqual(VAULT_WARN_FROM);
  expect(withDoor[0].t).toBeLessThan(VAULT_WARN_FROM + DT);
  expect(withDoor.at(-1)!.t).toBeLessThan(VAULT_SHUT_AT);
  expect(withDoor.at(-1)!.t).toBeGreaterThanOrEqual(VAULT_SHUT_AT - DT);
  expect(withDoor).toHaveLength(frames.filter((f) => f.t >= VAULT_WARN_FROM && f.t < VAULT_SHUT_AT).length);
  // Through the window the door holds a voice and the five nearest wave pieces the rest; outside it, the six nearest
  // (the voice the door frees goes back to the wave at the next re-pick).
  withDoor.forEach((f) => expect(f.on).toEqual([1, 2, 3, 4, 5, 500]));
  frames.filter((f) => f.t < VAULT_WARN_FROM || f.t >= VAULT_SHUT_AT + A.grindRepick).forEach((f) => expect(f.on).toEqual([1, 2, 3, 4, 5, 6]));
  // One voice for the whole window: stopped once, at the end, never churned frame to frame.
  expect(rec.of('grindStop').filter((c) => c.args[0] === 500).map((c) => c.t)).toEqual([withDoor.at(-1)!.t + DT]);
  // The door sounds as a slow ratchet, unlike the wave.
  const starts = rec.of('grindStart');
  expect(starts.filter((c) => c.args[0] === 500).every((c) => c.args[2] === true)).toBe(true);
  expect(starts.filter((c) => c.args[0] !== 500).every((c) => c.args[2] === false)).toBe(true);
});

test('R17: a clock jump into the warning window starts the door grind at once; a jump out stops it', () => {
  const rec = new Recorder();
  const door: Mover = { id: 500, x: 12, z: 0 };
  const scape = new Soundscape(rec, [{ vault: vault(2), door }]);
  expect(nightRun(scape, rec, 4, 105, 105 + DT, [])[0].on).toEqual([500]); // a debug jump: no vaultWarn event
  expect(nightRun(scape, rec, 4, 118, 118 + DT, [])[0].on).toEqual([]);
  expect(nightRun(scape, rec, 3, 105, 105 + DT, [])[0].on).toEqual([]); // not this vault's night
  // The door closing is also a moving piece: it keeps its one voice.
  expect(nightRun(scape, rec, 4, 114, 114 + DT, [door])[0].on).toEqual([500]);
});

test('R17: a wave that starts while a door is warning is voiced on its first frame', () => {
  const rec = new Recorder();
  const door: Mover = { id: 500, x: 12, z: 0 };
  const scape = new Soundscape(rec, [{ vault: vault(2), door }]);
  nightRun(scape, rec, 2, 101, 101.1, []); // the door holds a voice; the next re-pick is still 0.15 s off
  const [first] = nightRun(scape, rec, 2, 101.1, 101.1 + DT, [mover(1, 2, 0), mover(2, 3, 0)]);
  expect(first.on).toEqual([1, 2, 500]);
});

// ---- wind and the listener ----

test('wind blows by day, dies away over dusk, is still at night and rises again over dawn', () => {
  expect(windLevel({ day: 2, phase: 'day', t: 100 })).toBe(1);
  expect(windLevel({ day: 2, phase: 'dusk', t: CONFIG.DUSK / 2 })).toBeCloseTo(0.5);
  expect(windLevel({ day: 2, phase: 'night', t: 40 })).toBe(0);
  expect(windLevel({ day: 2, phase: 'dawn', t: CONFIG.DAWN / 2 })).toBeCloseTo(0.5);
  const { rec, run } = setup();
  run(DT, { tp: { day: 1, phase: 'dusk', t: CONFIG.DUSK / 4 } });
  expect(rec.last('wind')!.args[0]).toBeCloseTo(0.75);
});

test('the listener follows the player every frame', () => {
  const { rec, player, run } = setup();
  run(0.5, {}, () => {
    walk(player);
    player.yaw += 0.01;
  });
  expect(rec.of('setListener')).toHaveLength(30);
  expect(rec.last('setListener')!.args).toEqual([player.x, player.z, player.yaw]);
});

test('stop() silences the run, and frames that still come after it sound nothing: no wind back under the end screen', () => {
  const { rec, scape, player, run } = setup();
  run(0.5, { movers: [mover(1, player.x + 2, player.z)] }); // by day: wind up, a wall grinding
  expect(rec.of('grindStart').length).toBeGreaterThan(0);
  scape.stop(); // the run is won or lost
  expect(rec.of('silence')).toHaveLength(1);
  const after = rec.calls.length;
  // The frame that ended the run, and any after it: daylight, a moving wall, a Husk close by at night, walking.
  run(0.5, { movers: [mover(2, player.x + 2, player.z)] }, () => walk(player));
  run(0.5, { tp: NIGHT, hidden: true, husks: [husk(1, player.x + 3, player.z)] });
  expect(rec.calls.slice(after)).toEqual([]);
});

test('movement distance drives first-person feet, a landing plays once even if a third-person foot lands too', () => {
  const { run, rec } = setup();
  run(1, { stride: 0 });
  expect(rec.of('footstep')).toHaveLength(0);
  run(1, { stride: 4 * DT });
  expect(rec.of('footstep')).toHaveLength(2);
  run(DT, { land: 'ground', view: 'third' });
  run(0.1, { stride: 0.1 });
  expect(rec.of('footstep')).toHaveLength(3);
});

test('one nearby pre-wave ratchet, none in the distance, turning into the ordinary grind', () => {
  const { run, rec } = setup();
  const slab = { id: 101, x: 5, z: 0, alongX: true, halfLen: 2.3, halfT: 0.3 };
  run(DT, { preShift: [{ ...slab, x: 44 }, slab] });
  expect(rec.of('grindStart').map(c => c.args)).toEqual([[101, { x: 5, z: 0 }, true]]);
  run(DT, { movers: [slab] });
  expect(rec.last('grindStart')!.args[2]).toBe(false);
});
