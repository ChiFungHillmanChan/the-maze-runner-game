import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { COMPILE_DEADLINE_MS, LOOK_EASE, PeopleSystem, placeAt, type PeopleHost, type TalkPanel, gunToast } from '../../src/game/people';
import { QUIET_TIMEOUT_MS } from '../../src/render/gfx/startup';
import { talkAnchors } from '../../src/game/interact';
import type { StepFrame } from '../../src/game/system';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST, npcDef } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { SOL } from '../../src/people/lines/sol';
import { PLACE_IDS, placeSpot } from '../../src/people/places';
import { hurtToday, meetingPlace, poseAt } from '../../src/people/routine';
import { SPECIALS, hasFlag, livePeople, newPeople, setFlag } from '../../src/people/state';
import { caughtLine, type TalkView } from '../../src/people/talk';
import { EYE_LINE, prepareBody, type CharacterKit } from '../../src/render/characters';
import { VIEW_FOV } from '../../src/render/scene';
import { synthBody } from '../render/synthBody';

// The people as a run system: the routine's poses drawn as figures once the characters are in (ruling C8).

const kit = (): CharacterKit => ({
  bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants']))])),
  clips: new Map([['idle', new THREE.AnimationClip('Idle', 1, [])]]),
});

/** The talk panel as a test drives it: what it was last given, and the player's picks and Esc. */
class FakePanel implements TalkPanel {
  isOpen = false;
  shown: { name: string; view: TalkView; touch: boolean } | null = null;
  opened = 0;
  onChoose: (shown: number) => void = () => {};
  onClose: (back?: boolean) => void = () => {};
  open(name: string, view: TalkView, touch: boolean): void {
    this.isOpen = true;
    this.shown = { name, view, touch };
    this.opened++;
  }
  close(): void {
    this.isOpen = false;
  }
}

/** A run as the people system sees it: `h` is what a test moves, `ph` the host the system is given. */
function host(characters: Promise<CharacterKit>) {
  const h = {
    tp: { day: 2, phase: 'day', t: 30 } as TimePoint, timeScale: 1, compile: vi.fn((): Promise<unknown> => Promise.resolve()),
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 130),
    people: livePeople(newPeople()), panel: new FakePanel(), notify: vi.fn(), murmur: vi.fn(), hush: vi.fn(), freeLock: vi.fn(), requestLock: vi.fn(),
    touch: false, journal: false,
  };
  const ph: PeopleHost = {
    seed: 4, scene: h.scene, camera: h.camera, characters, compile: h.compile, timePoint: () => h.tp, timeScale: () => h.timeScale,
    tier: () => 'high', player: { x: 1e6, z: 1e6, pitch: 0 }, people: h.people, dialogue: h.panel, audio: { murmur: h.murmur, hush: h.hush },
    notify: h.notify, touch: () => h.touch, freeLock: h.freeLock, requestLock: h.requestLock, journalOpen: () => h.journal,
  };
  return { h, ph };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const frame = (tp: TimePoint, dt: number, player = { x: 1e6, z: 1e6, crouched: false }): StepFrame =>
  ({ dt, tp, jumped: false, input: {} as StepFrame['input'], player: player as StepFrame['player'], target: null });
const settle = () => new Promise((r) => setTimeout(r, 0));

const WHISPERERS = CAST.filter((d) => d.whisperer);
/** A time of day 2 when the whisperers all stand at their meeting (seed 4, as the host's). */
function meeting(): TimePoint {
  for (let t = 300; t < 450; t++) {
    const tp: TimePoint = { day: 2, phase: 'day', t };
    if (WHISPERERS.every((d) => { const p = poseAt(d, tp, 4); return p.activity === 'meet' && p.gait === 'still'; })) return tp;
  }
  throw new Error('no meeting');
}

test('the figures join once the characters are in, and the scene is compiled once for them', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  expect(h.scene.children).toContain(people.view);
  // The face layer is there from the start (render/people); the figures join it.
  expect(people.view.children).toEqual([people.view.faces.mesh]);
  await Promise.resolve();
  await Promise.resolve();
  expect(people.view.children).toHaveLength(CAST.length + 1);
  expect(h.compile).toHaveBeenCalledTimes(1);
  people.dispose();
  expect(h.scene.children).not.toContain(people.view);
});

test("nobody is drawn or answers until the kit's compile settles (ruling (a))", async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  let compiled!: () => void;
  h.compile.mockImplementation(() => new Promise<void>((done) => (compiled = done)));
  const people = new PeopleSystem(ph);
  await settle();
  expect(h.compile).toHaveBeenCalledTimes(1);
  // Rook staged in front of the camera (at the origin, looking north), 3 m out.
  people.stage('scene', [{ id: 'rook', x: 0, z: -3, yaw: 0, motion: 'idle' }]);
  people.draw(0, 1 / 60);
  expect(people.inView('rook')).toBe(false);
  expect(people.anchors()).toEqual([]);
  compiled();
  await settle();
  people.draw(0, 1 / 60);
  expect(people.inView('rook')).toBe(true);
  expect(people.anchors().some((a) => a.target.kind === 'talk' && a.target.npc === 'rook')).toBe(true);
  people.dispose();
});

/** Rook staged 3 m in front of the host's camera (at the origin, looking north): in view and answering once the figures are in. */
function rookInFront(people: PeopleSystem): void {
  people.stage('scene', [{ id: 'rook', x: 0, z: -3, yaw: 0, motion: 'idle' }]);
}
const rookAnswers = (people: PeopleSystem): boolean => people.anchors().some((a) => a.target.kind === 'talk' && a.target.npc === 'rook');

test("a compile that never settles holds the figures COMPILE_DEADLINE_MS of page time, the graphics load test's bound, logged once", async () => {
  expect(COMPILE_DEADLINE_MS).toBe(QUIET_TIMEOUT_MS);
  expect(COMPILE_DEADLINE_MS).toBe(10_000);
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { h, ph } = host(Promise.resolve(kit()));
  h.compile.mockImplementation(() => new Promise<void>(() => {})); // never settles
  const people = new PeopleSystem(ph);
  await vi.advanceTimersByTimeAsync(0);
  expect(h.compile).toHaveBeenCalledTimes(1);
  rookInFront(people);
  await vi.advanceTimersByTimeAsync(COMPILE_DEADLINE_MS - 1);
  people.draw(0, 1 / 60);
  expect(people.inView('rook')).toBe(false);
  expect(rookAnswers(people)).toBe(false);
  expect(warn).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  people.draw(0, 1 / 60);
  expect(people.inView('rook')).toBe(true);
  expect(rookAnswers(people)).toBe(true);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).toContain('10 s');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(warn).toHaveBeenCalledTimes(1); // once
  people.dispose();
});

test('a compile that settles in time leaves no deadline behind, and an ended run hears nothing from one', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const settled = host(Promise.resolve(kit()));
  const a = new PeopleSystem(settled.ph);
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(0); // the compile settled first: settleWithin cleared the timer
  a.dispose();
  const never = host(Promise.resolve(kit()));
  never.h.compile.mockImplementation(() => new Promise<void>(() => {}));
  const b = new PeopleSystem(never.ph);
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(1);
  b.dispose();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(COMPILE_DEADLINE_MS * 2);
  expect(warn).not.toHaveBeenCalled();
});

test('a compile that throws counts as settled: the figures show and answer, and the throw is logged once', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { h, ph } = host(Promise.resolve(kit()));
  h.compile.mockImplementation(() => { throw new Error('no context'); });
  const people = new PeopleSystem(ph);
  await settle();
  expect(h.compile).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);
  rookInFront(people);
  people.draw(0, 1 / 60);
  expect(people.inView('rook')).toBe(true);
  expect(rookAnswers(people)).toBe(true);
  people.dispose();
});

test('a failed load leaves the run playing on without figures', async () => {
  const { h, ph } = host(Promise.reject(new Error('offline')));
  const people = new PeopleSystem(ph);
  await new Promise((r) => setTimeout(r, 0));
  expect(people.view.children).toEqual([people.view.faces.mesh]); // no figures; the face layer, with no faces
  expect(h.compile).not.toHaveBeenCalled();
  people.step(frame(h.tp, 0));
  expect(() => people.draw(0, 1 / 60)).not.toThrow();
});

test('characters that come in after the run ended add nothing', async () => {
  let resolve!: (k: CharacterKit) => void;
  const { h, ph } = host(new Promise((r) => (resolve = r)));
  const people = new PeopleSystem(ph);
  people.dispose();
  resolve(kit());
  await new Promise((r) => setTimeout(r, 0));
  expect(people.view.children).toHaveLength(0);
  expect(h.compile).not.toHaveBeenCalled();
});

test('the figures follow the clock even with no step since it moved (a wake under the black, a paused start)', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  await new Promise((r) => setTimeout(r, 0));
  people.draw(0, 1 / 60);
  const want = (tp: TimePoint) => CAST.map((d) => poseAt(d, tp, 4));
  expect(people.sim.poses).toEqual(want(h.tp));
  h.tp = { day: 3, phase: 'dawn', t: 0 };
  people.draw(0, 1 / 60);
  expect(people.sim.poses).toEqual(want(h.tp));
});

test('a step hears game seconds: the frame\'s real dt times the time scale', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  const spy = vi.spyOn(people.sim, 'step');
  h.timeScale = 10;
  people.step(frame(h.tp, 0.05));
  expect(spy).toHaveBeenCalledWith(h.tp, 0.5, expect.objectContaining({ x: 1e6 }), null);
  expect(CONFIG.PEOPLE.yieldDist).toBe(0.9);
});

/** Rook's talk opened with the player 0.8 m from his feet, at the eye's own height, looking level; the look's target. */
function rookAt08(how: 'use' | 'talkTo') {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  const rook = people.sim.poses.find((p) => p.id === 'rook')!;
  Object.assign(ph.player, { x: rook.x + 0.8, z: rook.z, pitch: 0 });
  h.camera.position.set(rook.x + 0.8, CONFIG.PLAYER.eye, rook.z);
  h.camera.updateMatrixWorld();
  const opened = how === 'use' ? people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60)) : people.talkTo('rook');
  expect(opened).toBe(true);
  // Keep the lowest moving lip 0.1 radians below centre, the face 0.15 m nearer than the feet.
  return { h, ph, people, target: Math.atan2(EYE_LINE.stand - 0.22 - CONFIG.PLAYER.eye, 0.65) + 0.1 };
}

test("figuresReady is false until the kit's compile settles", async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  let compiled!: () => void;
  h.compile.mockImplementation(() => new Promise<void>((done) => (compiled = done)));
  const people = new PeopleSystem(ph);
  expect(people.figuresReady).toBe(false);
  await settle();
  expect(people.view.children).toHaveLength(CAST.length + 1); // the figures are built, but held for the compile
  expect(people.figuresReady).toBe(false);
  compiled();
  await settle();
  expect(people.figuresReady).toBe(true);
  people.dispose();
  // A kit that failed never brings them.
  const failed = new PeopleSystem(host(Promise.reject(new Error('no kit'))).ph);
  await settle();
  expect(failed.figuresReady).toBe(false);
  failed.dispose();
});

test('talkSpot is the partner\'s spot during a talk and null otherwise', () => {
  const { h, people } = rookAt08('use');
  const rook = people.sim.poses.find((p) => p.id === 'rook')!;
  expect(people.talkSpot).toMatchObject({ x: rook.x, z: rook.z });
  expect(people.talkSpot).toBe(people.talkSpot); // the talk's own, made once
  h.panel.onClose(); // Esc or the ×
  expect(people.talkSpot).toBeNull();
  people.dispose();
  const quiet = new PeopleSystem(host(Promise.resolve(kit())).ph); // no talk ever opened
  expect(quiet.talkSpot).toBeNull();
  quiet.dispose();
});

test('meetEyes measures from host.eyeY when it is given', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  ph.eyeY = () => 1.0; // third person: the eye, not the chase camera 2.65 m up
  ph.chaseAt = () => h.camera.position;
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  const rook = people.sim.poses.find((p) => p.id === 'rook')!;
  Object.assign(ph.player, { x: rook.x + 0.8, z: rook.z, pitch: 0 });
  h.camera.position.set(rook.x - 3.2, 2.65, rook.z);
  h.camera.updateMatrixWorld();
  expect(people.talkTo('rook')).toBe(true);
  easeFor(people, ph, LOOK_EASE);
  expect(ph.player.pitch).toBeCloseTo(Math.atan2(EYE_LINE.stand - 1.0, 0.65), 9);
  expect(ph.player.pitch).not.toBeCloseTo(Math.atan2(EYE_LINE.stand - 2.65, 0.65), 2); // the camera's y would aim down
  people.dispose();
});

/** Draws frames of `dt` real seconds until `seconds` have passed in all, the pitch after each. */
function easeFor(people: PeopleSystem, ph: PeopleHost, seconds: number, dt = 1 / 60): number[] {
  const pitches: number[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    people.draw(0, dt);
    pitches.push(ph.player.pitch);
  }
  return pitches;
}

test("first person at 0.8 m keeps a moving mouth above the tallest panel and the eyes in frame", () => {
  const { ph, people, target } = rookAt08('use');
  easeFor(people, ph, LOOK_EASE);
  expect(ph.player.pitch).toBeCloseTo(target, 9);
  // The four-reply panel can use the bottom 40%, starting at -0.2 in normalised device coordinates.
  const ndcY = (e: number): number => Math.tan(Math.atan2(e - CONFIG.PLAYER.eye, 0.65) - ph.player.pitch) / Math.tan((VIEW_FOV * Math.PI) / 360);
  expect(ndcY(EYE_LINE.stand - 0.08 - 0.14)).toBeGreaterThan(-0.2);
  expect(ndcY(EYE_LINE.stand - 0.08)).toBeGreaterThan(0);
  expect(ndcY(EYE_LINE.stand + 0.08)).toBeLessThan(0.5);
  // Looking level, even the eyes of the shortest person would be under the panel.
  expect(Math.tan(Math.atan2(EYE_LINE.stand - 0.08 - CONFIG.PLAYER.eye, 0.65)) / Math.tan((VIEW_FOV * Math.PI) / 360)).toBeLessThan(-0.2);
  people.dispose();
});

test('the look eases there over LOOK_EASE of real seconds, always toward it, and stays; a story talk (talkTo) eases too', () => {
  expect(LOOK_EASE).toBe(0.25);
  expect(LOOK_EASE).toBe(CONFIG.TALK.openGrace);
  for (const how of ['use', 'talkTo'] as const) {
    const { ph, people, target } = rookAt08(how);
    // Not a snap: the talk opens with the pitch where it was.
    expect(ph.player.pitch, how).toBe(0);
    // The pause menu holds the view (no real seconds): nothing moves.
    people.draw(0, 0);
    expect(ph.player.pitch, how).toBe(0);
    const pitches = easeFor(people, ph, LOOK_EASE);
    expect(pitches, how).toHaveLength(15);
    // Every frame toward the target, never past it, and there by LOOK_EASE.
    pitches.forEach((p, i) => expect(p, `${how} frame ${i}`).toBeLessThanOrEqual(i === 0 ? 0 : pitches[i - 1]));
    pitches.forEach((p) => expect(p).toBeGreaterThanOrEqual(target - 1e-12));
    expect(pitches[0], how).toBeGreaterThan(target * 0.05); // a glance, not a jump: under 5% of the way after one frame
    expect(pitches[7], how).toBeLessThan(target * 0.4); // past 40% by the middle
    expect(pitches[7], how).toBeGreaterThan(target * 0.6); // and short of 60%
    expect(pitches.at(-1), how).toBeCloseTo(target, 9);
    // Then still: more frames leave it there.
    easeFor(people, ph, 0.5);
    expect(ph.player.pitch, how).toBeCloseTo(target, 9);
    people.dispose();
  }
});

test('a talk that ends mid-look leaves the pitch where it is, as one that ends after does', () => {
  const { h, ph, people, target } = rookAt08('use');
  easeFor(people, ph, 0.1);
  const mid = ph.player.pitch;
  expect(mid).toBeLessThan(0);
  expect(mid).toBeGreaterThan(target);
  h.panel.onClose(); // Esc or the ×
  expect(people.holding()).toBe(false);
  easeFor(people, ph, 0.5);
  expect(ph.player.pitch).toBe(mid);
  people.dispose();
});

/** `fn`'s text as it runs, its comments taken out (as tests/render/people.test reads a method). */
const codeOf = (fn: unknown): string => String(fn).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test("the look's step makes nothing per frame: one state, kept, and no new, literal, closure or copy in its text", () => {
  const { ph, people } = rookAt08('use');
  const state = (people as unknown as { look: object }).look;
  easeFor(people, ph, LOOK_EASE);
  expect((people as unknown as { look: object }).look).toBe(state);
  // tests/render/people.test's reading for what makes an object, on the method each frame runs.
  const text = codeOf((PeopleSystem.prototype as unknown as Record<string, unknown>).easeLook);
  expect(text.length).toBeGreaterThan(20);
  for (const re of [
    /\bnew\s/, /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m, /(?:[=(,:?[]|\breturn)\s*\{/, /=>|\bfunction\b/, /\.\.\./, /`/,
    /\bfor\s*\([^;)]*\bof\b/, /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort)\(|\bArray\.from\b|\bObject\.(?:keys|values|entries|assign)\b/,
  ]) expect(re.test(text), String(re)).toBe(false);
  people.dispose();
});

test('a talk: E on Rook opens his intro, holds time and frees the pointer; a pick after the grace goes on; the last asks for the lock', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  let now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
  const rook = people.sim.poses.find((p) => p.id === 'rook')!;
  const start = h.people.trust.rook;

  expect(people.use({ kind: 'page', page: 1 }, frame(h.tp, 0))).toBe(false); // not a talk: Game's own
  expect(people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60))).toBe(true);
  expect(people.holding()).toBe(true);
  expect(h.panel.shown).toMatchObject({ name: 'Rook', view: { npc: 'rook', node: 'intro' }, touch: false });
  expect(h.freeLock).toHaveBeenCalledTimes(1);
  expect(h.people.trust.rook).toBe(start + CONFIG.TRUST.talk); // opening is a talk
  expect(h.murmur).toHaveBeenCalledTimes(1);
  expect(h.murmur.mock.calls[0][0]).toMatchObject({ x: rook.x, z: rook.z });
  // A phrase for each line on screen: his intro is three lines, so the murmur is three lines long.
  expect(h.panel.shown!.view.lines).toHaveLength(3);
  expect(h.murmur.mock.calls[0][2]).toBe(3);

  // The press that opened it is no pick: within the grace nothing is chosen.
  now += CONFIG.TALK.openGrace / 2;
  h.panel.onChoose(1);
  expect(h.panel.opened).toBe(1);
  now += CONFIG.TALK.openGrace;
  h.panel.onChoose(1); // "Who are all of you?": he is met, and the rules follow
  expect(h.panel.shown!.view.node).toBe('rules');
  expect(hasFlag(h.people, 'met.rook')).toBe(true);
  expect(h.people.trust.rook).toBe(start + CONFIG.TRUST.talk + CONFIG.TRUST.intro);
  expect(h.murmur).toHaveBeenCalledTimes(2);
  expect(h.murmur.mock.calls[1][2]).toBe(h.panel.shown!.view.lines.length);
  expect(h.requestLock).not.toHaveBeenCalled();
  h.panel.onChoose(9); // nothing shown there
  expect(h.panel.opened).toBe(2);
  h.panel.onChoose(0); // "I'll keep them.": the last reply
  expect(hasFlag(h.people, 'rook.rules')).toBe(true);
  expect(people.holding()).toBe(false);
  expect(h.panel.isOpen).toBe(false);
  expect(h.requestLock).toHaveBeenCalledTimes(1); // inside that click or keydown
  h.panel.onChoose(0); // the talk is over: a stray pick does nothing
  expect(h.requestLock).toHaveBeenCalledTimes(1);
  // "I'll be there." has an answer, said as the talk closes, once.
  expect(h.notify.mock.calls.filter(([t]) => String(t).startsWith('Rook: '))).toEqual([["Rook: Good. I'll be counting."]]);

  // Again the same day: the talk counts once a day. × Leave (touch mode) walks away with nothing applied, and the same
  // tap takes the run back to play (ruling P2-R42).
  const trust = h.people.trust.rook, flags = { ...h.people.story.flags };
  h.touch = true;
  people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
  expect(h.panel.shown).toMatchObject({ touch: true });
  expect(h.people.trust.rook).toBe(trust);
  now += 1;
  h.panel.onClose();
  expect(people.holding()).toBe(false);
  expect(h.people.story.flags).toEqual(flags);
  expect(h.requestLock).toHaveBeenCalledTimes(2);
  // The figures are told who is talking only while the talk is open.
  const update = vi.spyOn(people.view, 'update');
  people.draw(0, 1 / 60);
  expect(update.mock.calls[0][4]).toBeNull();
  people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
  people.draw(0, 1 / 60);
  expect(update.mock.calls[1][4]).toEqual({ id: 'rook', x: 1e6, y: 0, z: 1e6, opening: 0 });
  let jaw = 0.75;
  Object.defineProperty(ph.audio, 'murmurOpen', { get: () => jaw });
  ph.eyeY = () => 1.54;
  people.draw(0, 1 / 60);
  expect(update.mock.calls[2][4]).toMatchObject({ opening: 0.75, y: 1.54 });
  jaw = 0;
  people.draw(0, 0);
  expect(update.mock.calls[3][4]?.opening).toBe(0.75);
  people.draw(0, 1 / 60);
  expect(update.mock.calls[4][4]?.opening).toBe(0);
  // A run that ends mid-talk closes the panel.
  people.dispose();
  expect(h.panel.isOpen).toBe(false);
  expect(people.holding()).toBe(false);
});

test('X on a desktop goes straight back to play in that press: it paused the game as Esc does (blind play, round 7)', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
  expect(people.holding()).toBe(true);
  h.panel.onClose(true);
  expect(people.holding()).toBe(false);
  expect(h.requestLock).toHaveBeenCalledTimes(1);
});

test('leaving a talk (P2-R42): × on touch goes straight back to play in the same tap; Esc on a desktop lands on the pause menu', () => {
  for (const touch of [true, false]) {
    const { h, ph } = host(Promise.resolve(kit()));
    h.touch = touch;
    const people = new PeopleSystem(ph);
    people.step(frame(h.tp, 0));
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
    people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
    expect(people.holding()).toBe(true);
    const trust = { ...h.people.trust }, flags = { ...h.people.story.flags };
    now += 1;
    h.panel.onClose(); // the panel's close: × in touch mode, Esc on either
    expect(people.holding(), `touch ${touch}`).toBe(false);
    expect(h.panel.isOpen).toBe(false);
    expect(h.people.trust).toEqual(trust); // nothing applied
    expect(h.people.story.flags).toEqual(flags);
    // Touch: the run takes the player back at once. Desktop: the browser dropped the lock for Esc, so the run lands
    // on its pause menu and asks for nothing.
    expect(h.requestLock, `touch ${touch}`).toHaveBeenCalledTimes(touch ? 1 : 0);
    h.panel.onClose(); // a second close, with no talk open, does nothing more
    expect(h.requestLock).toHaveBeenCalledTimes(touch ? 1 : 0);
    vi.restoreAllMocks();
  }
});

test("every way a talk ends hushes the partner's murmur, once: ×/Esc, the last reply, a catch, the run's end", () => {
  const ends: Record<string, (people: PeopleSystem, h: ReturnType<typeof host>['h']) => void> = {
    'the panel closed (× or Esc)': (_, h) => h.panel.onClose(),
    'the last reply': (_, h) => {
      h.panel.onChoose(1); // Rook's intro: "Who are all of you?", then the rules
      h.panel.onChoose(0); // "I'll keep them.": the last reply, which ends it
    },
    'a catch (endTalk)': (people) => people.endTalk(),
    "the run's end (dispose)": (people) => people.dispose(),
  };
  for (const [how, end] of Object.entries(ends)) {
    const { h, ph } = host(Promise.resolve(kit()));
    const people = new PeopleSystem(ph);
    people.step(frame(h.tp, 0));
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
    people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
    expect(people.holding(), how).toBe(true);
    now += 1;
    expect(h.hush, how).not.toHaveBeenCalled(); // a talk open murmurs on (the next node's murmur cuts the last itself)
    end(people, h);
    expect(people.holding(), how).toBe(false);
    expect(h.hush, how).toHaveBeenCalledTimes(1);
    // Nothing open, nothing more to hush.
    h.panel.onClose();
    people.endTalk();
    expect(h.hush, how).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  }
});

test('a talk closing tells onTalkClosed once, with the partner: by its × and by its last reply (stage 5)', () => {
  const ends: Record<string, (h: ReturnType<typeof host>['h']) => void> = {
    'the panel closed (× or Esc)': (h) => h.panel.onClose(),
    'the last reply': (h) => {
      h.panel.onChoose(1); // Rook's intro: "Who are all of you?", then the rules
      h.panel.onChoose(0); // "I'll keep them.": the last reply, which ends it
    },
  };
  for (const [how, end] of Object.entries(ends)) {
    const { h, ph } = host(Promise.resolve(kit()));
    const people = new PeopleSystem(ph);
    const closed = vi.fn();
    people.onTalkClosed = closed;
    people.step(frame(h.tp, 0));
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
    people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
    expect(closed, how).not.toHaveBeenCalled();
    now += 1;
    end(h);
    expect(people.holding(), how).toBe(false);
    expect(closed.mock.calls, how).toEqual([['rook', false]]); // a press on him: not the story's
    h.panel.onClose(); // nothing open: nothing more
    people.endTalk();
    expect(closed, how).toHaveBeenCalledTimes(1);
    people.dispose();
    vi.restoreAllMocks();
  }
});

test('a talk the story opened (talkTo) says so as it closes, and a press on them after it does not (NG-6)', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  const closed = vi.fn();
  people.onTalkClosed = closed;
  people.step(frame(h.tp, 0));
  expect(people.talkTo('rook')).toBe(true);
  people.endTalk();
  people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
  expect(people.talkingTo).toBe('rook');
  people.endTalk();
  expect(closed.mock.calls).toEqual([['rook', true], ['rook', false]]);
  people.dispose();
});

test("a live special's unlock is a toast, once; a hook special's unlocks without a word", () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  let now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
  // Ewan's sharp tools are live: the talk that brings him to their level says so.
  const ewan = SPECIALS.ewan!;
  h.people.trust.ewan = CONFIG.TRUST.levels[ewan.level - 1] - CONFIG.TRUST.talk;
  people.use({ kind: 'talk', npc: 'ewan' }, frame(h.tp, 1 / 60));
  expect(hasFlag(h.people, 'special.ewan')).toBe(true);
  expect(h.notify.mock.calls).toEqual([[ewan.label]]);
  now += 1;
  h.panel.onClose();
  // Rook's is a hook: it unlocks, and nothing is said.
  const rook = SPECIALS.rook!;
  expect(rook.live).toBe(false);
  h.people.trust.rook = CONFIG.TRUST.levels[rook.level - 1] - CONFIG.TRUST.talk;
  people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
  expect(hasFlag(h.people, 'special.rook')).toBe(true);
  now += 1;
  h.panel.onClose();
  // The next day Ewan's talk counts again, but his special is long since unlocked: no second toast.
  h.tp = { ...h.tp, day: h.tp.day + 1 };
  people.step(frame(h.tp, 0));
  people.use({ kind: 'talk', npc: 'ewan' }, frame(h.tp, 1 / 60));
  expect(h.notify.mock.calls).toEqual([[ewan.label]]);
});

test("a talk opens on the trust its own talk event leaves: the first node sees the level, and the special, just reached", () => {
  // Stand-in scripts, gated on what opening the talk brings: Rook's level 1, and Ewan's special (at his level 2).
  const written = { rook: SCRIPTS.rook, ewan: SCRIPTS.ewan };
  const two = [{ text: 'Right.', next: 'end' }, { text: 'Sure.', next: 'end' }];
  SCRIPTS.rook = {
    npc: 'rook', openers: [{ when: { trust: [1, 3] }, node: 'known' }, { when: {}, node: 'wary' }],
    nodes: { known: { lines: ['You again.'], replies: two }, wary: { lines: ['Who are you?'], replies: two } }, everyday: [], storyTopics: [],
  };
  SCRIPTS.ewan = {
    npc: 'ewan', openers: [{ when: { flag: 'special.ewan' }, node: 'sharp' }, { when: {}, node: 'blunt' }],
    nodes: { sharp: { lines: ['Give me your tools.'], replies: two }, blunt: { lines: ['Hm.'], replies: two } }, everyday: [], storyTopics: [],
  };
  try {
    const { h, ph } = host(Promise.resolve(kit()));
    const people = new PeopleSystem(ph);
    people.step(frame(h.tp, 0));
    vi.spyOn(performance, 'now').mockImplementation(() => 100_000);
    h.people.trust.rook = CONFIG.TRUST.levels[0] - CONFIG.TRUST.talk;
    people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
    expect(h.people.trust.rook).toBe(CONFIG.TRUST.levels[0]);
    expect(h.panel.shown!.view.node).toBe('known');
    h.panel.onClose();
    h.people.trust.ewan = CONFIG.TRUST.levels[1] - CONFIG.TRUST.talk;
    people.use({ kind: 'talk', npc: 'ewan' }, frame(h.tp, 1 / 60));
    expect(hasFlag(h.people, 'special.ewan')).toBe(true);
    expect(h.panel.shown!.view.node).toBe('sharp');
  } finally {
    Object.assign(SCRIPTS, written);
  }
});

test('Sol says nothing: a toast that marks him met and opens nothing', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  expect(people.use({ kind: 'talk', npc: 'sol' }, frame(h.tp, 1 / 60))).toBe(true);
  expect(h.notify).toHaveBeenCalledTimes(1);
  expect(SOL.silent!.lines).toContain(h.notify.mock.calls[0][0]);
  expect(h.people.story.flags['met.sol']).toBe(h.tp.day);
  expect(people.holding()).toBe(false);
  expect(h.panel.opened).toBe(0);
  expect(h.freeLock).not.toHaveBeenCalled();
});

test('someone lying hurt opens no talk: a toast says Juno is seeing to them, and the prompt still reads Talk to', () => {
  const hurt = hurtToday(4, 2)!;
  expect(hurt).toBeTruthy();
  const def = npcDef(hurt);
  const noon: TimePoint = { day: 2, phase: 'day', t: 300 };
  expect(poseAt(def, noon, 4)).toMatchObject({ activity: 'hurt', gait: 'still', onStage: true });
  const { h, ph } = host(Promise.resolve(kit()));
  h.tp = noon;
  const people = new PeopleSystem(ph);
  people.step(frame(noon, 0));
  const trust = h.people.trust[hurt];
  expect(people.use({ kind: 'talk', npc: hurt }, frame(noon, 1 / 60))).toBe(true);
  expect(h.notify).toHaveBeenCalledTimes(1);
  expect(h.notify).toHaveBeenCalledWith(`${def.name} is hurt. Juno is seeing to them.`);
  expect(people.holding()).toBe(false);
  expect(h.panel.opened).toBe(0);
  expect(h.freeLock).not.toHaveBeenCalled();
  expect(h.people.trust[hurt]).toBe(trust); // no talk, no trust
  expect(h.people.story.flags[`met.${hurt}`]).toBeUndefined();
  // Their anchor stays, so the prompt appears.
  expect(talkAnchors(people.sim.poses).some((a) => a.target.kind === 'talk' && a.target.npc === hurt)).toBe(true);
  // Before the injury (at breakfast), the same person talks as ever.
  const morning: TimePoint = { day: 2, phase: 'day', t: 30 };
  h.tp = morning;
  people.step(frame(morning, 0));
  expect(people.sim.poses.find((p) => p.id === hurt)!.activity).not.toBe('hurt');
  h.notify.mockClear();
  people.use({ kind: 'talk', npc: hurt }, frame(morning, 1 / 60));
  expect(h.notify).not.toHaveBeenCalledWith(`${def.name} is hurt. Juno is seeing to them.`);
});

test('with the stolen gun in your hand nobody talks (SL-12): a toast says they keep away, and no talk opens, by a press or by the story; no trust, not met', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  expect(people.gunOut()).toBe(false); // nobody holds it until the story says so
  let gun = true;
  people.gunOut = () => gun;
  const trust = h.people.trust.rook;
  expect(gunToast('Rook')).toBe('Rook keeps away from the gun, and says nothing.');
  expect(people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60))).toBe(true);
  expect(h.notify.mock.calls).toEqual([[gunToast('Rook')]]);
  expect(people.talkTo('rook')).toBe(false);
  expect(people.holding()).toBe(false);
  expect(h.panel.opened).toBe(0);
  expect(h.freeLock).not.toHaveBeenCalled();
  expect(h.people.trust.rook).toBe(trust); // no talk, no trust
  expect(h.people.story.flags['met.rook']).toBeUndefined();
  // Sol's silent line is a talk too: not said, and he is not met by it.
  h.notify.mockClear();
  people.use({ kind: 'talk', npc: 'sol' }, frame(h.tp, 1 / 60));
  expect(h.notify.mock.calls).toEqual([[gunToast('Sol')]]);
  expect(h.people.story.flags['met.sol']).toBeUndefined();
  // Their anchors stay, so the prompt appears, as it does for someone lying hurt.
  expect(talkAnchors(people.sim.poses).some((a) => a.target.kind === 'talk' && a.target.npc === 'rook')).toBe(true);
  // With no gun out, the same person talks as ever.
  gun = false;
  h.notify.mockClear();
  people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60));
  expect(h.panel.opened).toBe(1);
  expect(h.notify).not.toHaveBeenCalledWith(gunToast('Rook'));
});

test('nobody is a use target until the figures are in, nor ever after a failed load (C8)', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  expect(people.sim.poses.some((p) => p.onStage)).toBe(true);
  expect(people.anchors()).toEqual([]);
  await settle();
  // Anyone out on a run, walking out to the gate included, is on stage but not to be talked to.
  expect(people.anchors().length).toBe(people.sim.poses.filter((p) => p.onStage && p.activity !== 'away').length);

  const failed = host(Promise.reject(new Error('offline')));
  const none = new PeopleSystem(failed.ph);
  none.step(frame(failed.h.tp, 0));
  await settle();
  expect(none.anchors()).toEqual([]);
});

test('no talk opens while the journal is open: nobody answers E or Use', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  await settle();
  people.step(frame(h.tp, 0));
  h.journal = true;
  expect(people.anchors()).toEqual([]);
  h.journal = false;
  expect(people.anchors().length).toBeGreaterThan(0);
});

test('seen by the whisperers: one toast, the nearest one\'s curt line, and they walk off; nobody sees before the figures are in', async () => {
  const tp = meeting(), place = meetingPlace(4, tp.day);
  const mid = [0, 1, 2].map((k) => placeSpot(place, k)).reduce((m, s) => ({ x: m.x + s.x / 3, z: m.z + s.z / 3 }), { x: 0, z: 0 });
  const player = { ...mid, crouched: true }; // in their midst: no cover hides that
  const { h, ph } = host(Promise.resolve(kit()));
  h.tp = tp;
  const people = new PeopleSystem(ph);
  people.step(frame(tp, 0, player)); // the figures are not in yet: nobody to see the player
  expect(h.notify).not.toHaveBeenCalled();
  await settle();
  people.step(frame(tp, 0, player));
  expect(h.notify).toHaveBeenCalledTimes(1);
  const [text] = h.notify.mock.calls[0];
  // The nearest one's own curt line for the day (Task 13b), then the note that they saw you creeping.
  expect(WHISPERERS.map((d) => `${d.name}: ${caughtLine(SCRIPTS[d.id]!, tp.day)} They saw you creeping up.`)).toContain(text);
  for (const d of WHISPERERS) {
    expect(people.sim.atMeeting(d.id)).toBe(false);
    expect(h.people.story.flags[`spied.${d.id}`]).toBe(tp.day);
  }
});

test('a reply that breaks up the meeting sends the whisperers off', async () => {
  const tp = meeting();
  // No script of Phase 2 opens on a meeting (ruling P2-R19): this one stands in for Phase 4's use of the hook.
  const written = SCRIPTS.dace;
  SCRIPTS.dace = {
    npc: 'dace',
    openers: [{ when: { meeting: true }, node: 'caught' }, { when: {}, node: 'later' }],
    nodes: {
      caught: { lines: ['We were just talking.'], replies: [{ text: 'Sorry.', next: 'end', effects: [{ breakMeeting: true }] }, { text: 'About what?', next: 'end', effects: [{ breakMeeting: true }] }] },
      later: { lines: ['Later.'], replies: [{ text: 'Fine.', next: 'end' }, { text: 'Sure.', next: 'end' }] },
    },
    everyday: [],
    storyTopics: [],
  };
  try {
    const { h, ph } = host(Promise.resolve(kit()));
    h.tp = tp;
    const people = new PeopleSystem(ph);
    people.step(frame(tp, 0)); // the player far off: unseen
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
    const brk = vi.spyOn(people.sim, 'breakMeeting');
    people.use({ kind: 'talk', npc: 'dace' }, frame(tp, 1 / 60));
    expect(h.panel.shown).toMatchObject({ name: 'Dace', view: { node: 'caught' } });
    now += 1;
    h.panel.onChoose(0);
    expect(brk).toHaveBeenCalledTimes(1);
    for (const d of WHISPERERS) expect(people.sim.atMeeting(d.id)).toBe(false);
  } finally {
    SCRIPTS.dace = written;
  }
});

test("the whisperers' caught line names the player by the name the story gave (Task 13)", async () => {
  const tp = meeting(), place = meetingPlace(4, tp.day);
  const mid = [0, 1, 2].map((k) => placeSpot(place, k)).reduce((m, s) => ({ x: m.x + s.x / 3, z: m.z + s.z / 3 }), { x: 0, z: 0 });
  const written = WHISPERERS.map((d) => SCRIPTS[d.id]!.caught);
  for (const d of WHISPERERS) SCRIPTS[d.id]!.caught = ['Off you go, {name}.'];
  try {
    const { h, ph } = host(Promise.resolve(kit()));
    h.tp = tp;
    const people = new PeopleSystem(ph);
    people.storyName = () => 'Ash';
    await settle();
    people.step(frame(tp, 0, { ...mid, crouched: false }));
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify.mock.calls[0][0]).toMatch(/: Off you go, Ash\.$/);
    people.dispose();
  } finally {
    WHISPERERS.forEach((d, i) => (SCRIPTS[d.id]!.caught = written[i]));
  }
});

test("a talk's `at` holds where the partner stands at that place and not elsewhere, staged there or not (Task 13)", async () => {
  const written = SCRIPTS.dace;
  SCRIPTS.dace = {
    npc: 'dace',
    openers: [{ when: { at: ['campfire'] }, node: 'fire' }, { when: {}, node: 'other' }],
    nodes: {
      fire: { lines: ['Warm here.'], replies: [{ text: 'It is.', next: 'end' }, { text: 'Mm.', next: 'end' }] },
      other: { lines: ['Busy.'], replies: [{ text: 'Sorry.', next: 'end' }, { text: 'Later.', next: 'end' }] },
    },
    everyday: [],
    storyTopics: [],
  };
  try {
    const { h, ph } = host(Promise.resolve(kit()));
    const people = new PeopleSystem(ph);
    people.step(frame(h.tp, 0));
    const fire = placeSpot('campfire', 1), cook = placeSpot('cookhouse', 0);
    people.stage('story', [{ id: 'dace', x: fire.x, z: fire.z, yaw: 0, motion: 'idle' }]);
    expect(people.talkTo('dace')).toBe(true);
    expect(h.panel.shown?.view.node).toBe('fire');
    people.endTalk();
    people.stage('story', [{ id: 'dace', x: cook.x, z: cook.z, yaw: 0, motion: 'idle' }]);
    expect(people.talkTo('dace')).toBe(true);
    expect(h.panel.shown?.view.node).toBe('other');
    people.endTalk();
    // Between places, at none.
    people.stage('story', [{ id: 'dace', x: (fire.x + cook.x) / 2, z: (fire.z + cook.z) / 2, yaw: 0, motion: 'idle' }]);
    expect(placeAt({ x: (fire.x + cook.x) / 2, z: (fire.z + cook.z) / 2, place: 'cookhouse' })).toBeUndefined();
    expect(placeAt({ ...fire, place: 'cookhouse' })).toBe('campfire');
    expect(placeAt({ ...cook, place: 'cookhouse' })).toBe('cookhouse');
    people.dispose();
  } finally {
    SCRIPTS.dace = written;
  }
});

test("Ivo's bed talk opens where the story lays him, at the healer's third spot, and not once he is up (UI-7)", () => {
  const { h, ph } = host(Promise.resolve(kit()));
  // Lost in the night of day 16, found hurt at his gate at its dawn: beats/maptube lays him at the healer's on day 17 only.
  for (const flag of ['met.ivo', 'rescue.found', 'rescue', 'rescue.lost', 'm.rescue', 'ivo.hurt']) setFlag(h.people, flag, flag === 'met.ivo' ? 1 : 16);
  h.tp = { day: 17, phase: 'day', t: 200 };
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  const bed = placeSpot('healer', 2), fire = placeSpot('campfire', 0);
  // The place a talk reads at the bed is the healer's, whatever place his day has him bound for.
  for (const place of PLACE_IDS) expect(placeAt({ x: bed.x, z: bed.z, place }), place).toBe('healer');
  people.stage('story', [{ id: 'ivo', x: bed.x, z: bed.z, yaw: bed.yaw, motion: 'lie' }]);
  expect(people.talkTo('ivo')).toBe(true);
  expect(h.panel.shown?.view.node).toBe('laidUp');
  people.endTalk();
  // The day after he is on his feet: he no longer says he is lying still, wherever he stands.
  h.tp = { day: 18, phase: 'day', t: 200 };
  people.stage('story', [{ id: 'ivo', x: fire.x, z: fire.z, yaw: 0, motion: 'idle' }]);
  expect(people.talkTo('ivo')).toBe(true);
  expect(h.panel.shown?.view.node).not.toBe('laidUp');
  people.endTalk();
  people.dispose();
});

test('a staged person the story hides is off stage: neither met nor talked to, and talkTo opens nothing', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  const fire = placeSpot('campfire', 0);
  people.stage('story', [{ id: 'ivo', x: fire.x, z: fire.z, yaw: 0, motion: 'idle', hidden: true }]);
  expect(people.poses.find((p) => p.id === 'ivo')).toMatchObject({ onStage: false });
  expect(talkAnchors(people.poses).some((a) => a.target.kind === 'talk' && a.target.npc === 'ivo')).toBe(false);
  expect(people.talkTo('ivo')).toBe(false);
  expect(h.panel.isOpen).toBe(false);
  expect(people.talkingTo).toBeNull();
  people.dispose();
});

test('the work layer stages people under the story, and lets them go', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  const at = (id: string) => people.poses.find((p) => p.id === id)!;
  const before = { x: at('ewan').x, z: at('ewan').z };
  people.stage('work', [{ id: 'ewan', x: 38, z: -11.57, yaw: 0, motion: 'idle' }]);
  expect(at('ewan')).toMatchObject({ x: 38, z: -11.57, onStage: true });
  people.stage('story', [{ id: 'ewan', x: 5, z: 6, yaw: 0, motion: 'idle' }]);
  expect(at('ewan')).toMatchObject({ x: 5, z: 6 }); // the story's wins over work's
  people.stage('story', null);
  expect(at('ewan')).toMatchObject({ x: 38, z: -11.57 });
  people.stage('work', null);
  expect({ x: at('ewan').x, z: at('ewan').z }).toEqual(before);
  people.dispose();
});

test("the drive layer stages people over work and under the story, hides them, and lets them go", async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  people.step(frame(h.tp, 0));
  const at = (id: string) => people.poses.find((p) => p.id === id)!;
  const before = { x: at('lio').x, z: at('lio').z };
  people.stage('drive', [{ id: 'lio', x: -34, z: 42.6, yaw: 0, motion: 'idle' }]);
  expect(at('lio')).toMatchObject({ x: -34, z: 42.6, onStage: true });
  people.stage('work', [{ id: 'lio', x: 38, z: -11.57, yaw: 0, motion: 'idle' }]);
  expect(at('lio')).toMatchObject({ x: -34, z: 42.6 }); // the truck's wins over work's
  people.stage('story', [{ id: 'lio', x: 5, z: 6, yaw: 0, motion: 'idle' }]);
  expect(at('lio')).toMatchObject({ x: 5, z: 6 }); // the story's wins over the truck's
  people.stage('story', null);
  people.stage('work', null);
  people.stage('drive', [{ id: 'lio', x: -32.5, z: 42.6, yaw: 0, motion: 'sit', hidden: true }]);
  expect(at('lio')).toMatchObject({ x: -32.5, z: 42.6, onStage: false });
  people.stage('drive', null);
  expect({ x: at('lio').x, z: at('lio').z }).toEqual(before);
  people.dispose();
});

test("the beta's part in talks (beta stage 04): its opening, its name, its own replies, and a silent approach", async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  const silent = vi.fn();
  const answer: TalkView = { npc: 'rook', node: 'cast.strike', lines: ['Nobody moves. Got it.'], replies: [{ text: 'All right.', index: -2 }] };
  people.beta = {
    nameOf: (id) => (id === 'rook' ? 'Unnamed' : npcDef(id).name),
    own: (id) => (id === 'mara' ? { npc: 'mara', node: 'cast.unnamed', lines: ['(unwritten)'], replies: [{ text: '…', index: -2 }] } : null),
    opening: (_id, view) => ({ ...view, lines: ['Lead.', ...view.lines], replies: [...view.replies, { text: 'Mine', index: -1 }] }),
    pick: (_id, view, shown) => (view.replies[shown]?.index === -1 ? answer : view.replies[shown]?.index === -2 ? null : undefined),
    silent,
  };
  people.step(frame(h.tp, 0));
  let now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
  expect(people.use({ kind: 'talk', npc: 'rook' }, frame(h.tp, 1 / 60))).toBe(true);
  const opened = h.panel.shown!;
  expect(opened.name).toBe('Unnamed');
  expect(opened.view.lines[0]).toBe('Lead.');
  now += CONFIG.TALK.openGrace * 2;
  h.panel.onChoose(opened.view.replies.length - 1); // the beta's own reply: its answer shows, the session untouched
  expect(h.panel.shown!.view).toBe(answer);
  expect(hasFlag(h.people, 'rook.rules')).toBe(false);
  h.panel.onChoose(0); // its end
  expect([people.holding(), h.panel.isOpen]).toEqual([false, false]);
  expect(h.requestLock).toHaveBeenCalledTimes(1);
  people.use({ kind: 'talk', npc: 'sol' }, frame(h.tp, 1 / 60)); // Sol's silence still counts
  expect(silent).toHaveBeenCalledWith('sol');
  const mara = h.people.trust.mara;
  expect(people.use({ kind: 'talk', npc: 'mara' }, frame(h.tp, 1 / 60))).toBe(true); // the beta's own talk, in place of hers
  expect(h.panel.shown!.view.lines).toEqual(['(unwritten)']);
  expect(h.people.trust.mara).toBe(mara); // no trust for it
  h.panel.onChoose(0);
  expect(people.holding()).toBe(false);
  await settle();
  people.stage('scene', [{ id: 'rook', x: 0, z: -3, yaw: 0, motion: 'idle' }]);
  expect(people.anchors().find((a) => a.target.kind === 'talk' && a.target.npc === 'rook')?.target).toEqual({ kind: 'talk', npc: 'rook', name: 'Unnamed' });
  people.setFaceless(['arlo']);
  expect([...people.view.faceless]).toEqual(['arlo']);
  people.dispose();
});
