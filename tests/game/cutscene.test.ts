import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { SPAWN } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { CutscenePlayer, HANDBACK_FADE, cutsceneStep, storyCage, type SceneGate } from '../../src/game/cutscene';
import { addDebugKeys, type DebugHost } from '../../src/game/debugKeys';
import { PeopleSystem, type PeopleHost, type StagePose, type TalkPanel } from '../../src/game/people';
import { newPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import { BODY_IDS } from '../../src/people/bodies';
import { npcDef, type NpcId } from '../../src/people/cast';
import { placeSpot, type Spot } from '../../src/people/places';
import { livePeople, newPeople } from '../../src/people/state';
import { prepareBody, type CharacterKit, type Motion } from '../../src/render/characters';
import { VIEW_FOV } from '../../src/render/scene';
import { SCENE_IDS, type SceneId } from '../../src/story/ids';
import { withName } from '../../src/story/names';
import { ACTOR_SPEED, readFor, resolveAt, sceneFrame, type Scene, type SceneFrame } from '../../src/story/scene';
import { ACT1_SCENES } from '../../src/story/scenes/act1';
import { ACT2_SCENES } from '../../src/story/scenes/act2';
import { LIFT_SCENES } from '../../src/story/scenes/lift';
import { BOTTOM } from '../../src/story/cutBeds';
import { LIFT_OUT } from '../../src/story/lift';
import { BRAKE, LANDING, LOW_DECK, TOP_DECK, deckHeight } from '../../src/story/liftRide';
import { createWorld } from '../../src/core/world';
import { newRoster } from '../../src/people/roster';
import { endingSite } from '../../src/story/endingSites';
import { S5 } from '../../src/story/script/s5';
import { ENDINGS_DEV_SCENES } from '../../src/story/scenes/endingsDev';
import { ENDINGS_A_SCENES } from '../../src/story/scenes/endingsA';
import { letterboxPx, type OverlayFrame } from '../../src/ui/cutscene';
import { synthBody } from '../render/synthBody';
import { STYLES, cssDepth } from '../ui/css';

// The cutscene player (Task 9): it plays a scene's frames on real seconds while time stands still, films the shaft and
// the cage, hands the subtitles to the overlay, stages the actors, and hands the player back where the scene ends.

/** The scenes these tests play, by id; any other id is a small card scene, standing in for one the test did not write. */
const written = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../src/story/scenes/index', () => {
  const stand = (id: SceneId): Scene => ({
    id, length: 3, letterbox: true, cast: [], marks: [], lines: [],
    camera: [{ t: 0, eye: { ref: 'player' }, look: { ref: 'player', fwd: 5 } }],
    cues: [{ t: 0, kind: 'card', text: id, for: 3 }],
  });
  return { SCENES: {}, sceneFor: (id: SceneId) => (written.get(id) as Scene | undefined) ?? stand(id) };
});

afterEach(() => {
  written.clear();
  vi.restoreAllMocks();
});

/** A scene filmed from the player's eye, `length` s long, with what a test adds. */
const scene = (id: SceneId, over: Partial<Scene> = {}): Scene => {
  const s: Scene = {
    id, length: 4, letterbox: true, cast: [], marks: [], lines: [], cues: [],
    camera: [{ t: 0, eye: { ref: 'player' }, look: { ref: 'player', fwd: 5 } }],
    ...over,
  };
  written.set(id, s);
  return s;
};

const FRAME = 1 / 60;

/** A player on fakes: the overlay, the people's stage, the sounds and the cage record what they are given. */
function rig(opening?: () => boolean) {
  const kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(VIEW_FOV, 1.6, 0.1, 100) };
  const shown: OverlayFrame[] = [];
  const overlay = { hidden: 0, show: (f: OverlayFrame) => void shown.push(f), hide: () => void overlay.hidden++ };
  const staged: (readonly StagePose[] | null)[] = [];
  const people = { stage: (layer: 'scene' | 'story', poses: readonly StagePose[] | null) => void (layer === 'scene' && staged.push(poses)) };
  const audio = { story: vi.fn(), hushStory: vi.fn(), filmFrom: vi.fn() };
  const cage = Object.assign(new THREE.Object3D(), { storyPose: vi.fn() });
  cage.position.set(SPAWN.x - 3, 0, SPAWN.z - 2);
  cage.rotation.y = 0.4;
  const player = Object.assign(newPlayer(0), { x: SPAWN.x, z: SPAWN.z, yaw: 0.3, pitch: -0.2 });
  const held = { skip: false };
  const gate: SceneGate = { talking: false, menuOpen: false, blackout: false, hidden: false, tabHidden: false };
  const npcs = new Map<NpcId, Spot>([['rook', { x: SPAWN.x + 4, z: SPAWN.z, yaw: Math.PI }]]);
  const anchors = vi.fn(() => ({
    player: { x: player.x, z: player.z, yaw: player.yaw },
    npc: (id: NpcId): Spot => {
      const s = npcs.get(id);
      if (!s) throw new Error(`${id} is not here`);
      return s;
    },
    place: placeSpot,
    site: {},
  }));
  const name = { now: 'Ash' as string | null };
  const fades: number[] = []; // the hand-back's black over the world, as set each frame
  const said = { dev: vi.fn(), screen: vi.fn(), screensOff: vi.fn(), fx: vi.fn() }; // beta stage 11 and 12's cues, and a scene's end
  const cut = new CutscenePlayer({
    kit, overlay, people, audio, cage, anchors, player, input: () => ({ skipHeld: held.skip }), gate: () => gate, name: () => name.now,
    fade: (level) => void fades.push(level), opening, ...said,
  });
  const done: [SceneId, boolean][] = [];
  cut.onDone = (id, skipped) => void done.push([id, skipped]);
  /** One frame of the game: a step of play (only while nothing pauses it), then the draw. */
  const frame = (dt = FRAME) => {
    if (!cut.filming()) cut.startNext();
    const f = cut.advance(dt);
    cut.draw();
    return f;
  };
  /** Frames of `dt` until `seconds` have gone by. */
  const run = (seconds: number, dt = FRAME) => {
    for (let t = 0; t < seconds - 1e-9; t += dt) frame(dt);
  };
  return { kit, shown, overlay, staged, audio, cage, player, held, gate, npcs, anchors, name, cut, done, frame, run, fades, said };
}

test("beta stage 12: a scene's dev and screen cues play once each at their time, none on a skip, and its end takes the screens down", () => {
  const site = endingSite('scare', createWorld(1), newRoster());
  written.set('end.scare', ENDINGS_DEV_SCENES.find((s) => s.id === 'end.scare'));
  const a = rig();
  a.cut.play({ id: 'end.scare', site });
  a.run(3);
  expect(a.said.dev.mock.calls).toEqual([['end.scare.0', S5.scare.lines[0]!.text, undefined]]);
  a.run(15);
  expect(a.said.dev).toHaveBeenCalledTimes(2);
  expect(a.said.screen.mock.calls).toEqual([['rows', 'on'], ['uninstall', 'on']]);
  expect(a.said.screensOff).not.toHaveBeenCalled();
  while (a.cut.filming()) a.frame();
  expect(a.said.screensOff).toHaveBeenCalledTimes(1);
  expect(a.said.screen).toHaveBeenCalledTimes(2);
  // Skipped: the cues still to come never play, and the screens come down all the same.
  written.set('end.scare', ENDINGS_DEV_SCENES.find((s) => s.id === 'end.scare'));
  const b = rig();
  b.cut.play({ id: 'end.scare', site });
  b.run(1);
  b.held.skip = true;
  b.run(CONFIG.SCENES.skipHold + 0.2);
  expect(b.cut.filming()).toBe(false);
  expect([b.said.dev.mock.calls.length, b.said.screen.mock.calls.length, b.said.screensOff.mock.calls.length]).toEqual([0, 0, 1]);
});

// Beta 15c: Not Responding holds the frame (fx freeze), Shelved the people (screen freeze); a skip of either, or its
// end, takes both down, so neither is left holding play.
test('a skip of either freeze takes both freezes down: the screens off (the people free) and every effect down (the frame drawn)', () => {
  const site = endingSite('axed', createWorld(1), newRoster());
  for (const [id, scenes] of [['end.crash', ENDINGS_A_SCENES], ['end.axed', ENDINGS_DEV_SCENES]] as const) {
    written.set(id, scenes.find((s) => s.id === id));
    const a = rig();
    a.cut.play({ id, site });
    a.run(id === 'end.crash' ? 0.5 : 7); // past its freeze
    const held = id === 'end.crash' ? a.said.fx.mock.calls.some(([c]) => c?.fx === 'freeze' && c.state === 'on') : a.said.screen.mock.calls.some(([s, st]) => s === 'freeze' && st === 'on');
    expect(held, id).toBe(true);
    a.held.skip = true;
    a.run(CONFIG.SCENES.skipHold + 0.2);
    expect(a.cut.filming(), id).toBe(false);
    expect(a.said.screensOff, id).toHaveBeenCalledTimes(1);
    expect(a.said.fx.mock.calls.at(-1), id).toEqual([null]);
  }
});

test('before the scene a run opens on, each frame is drawn black as a scene\'s own fade at 1, never the blackout a scene waits for; the black ends as a scene starts, or once the run no longer opens on one (R15)', () => {
  const BLACK: OverlayFrame = { letterbox: 0, line: null, fade: 1, flash: 0, card: null, skip: 0, live: null, filming: false };
  const due = { now: true };
  const a = rig(() => due.now);
  expect(a.cut.openingBlack).toBe(true); // asked afresh: true before any frame has drawn it (R17)
  for (let i = 0; i < 3; i++) a.frame();
  expect(a.cut.openingBlack).toBe(true);
  expect(a.shown).toEqual([BLACK, BLACK, BLACK]);
  expect(a.overlay.hidden).toBe(0);
  a.cut.play({ id: 'nameFlash' }); // nothing in its way: it starts under the black, and draws its own frames
  a.frame();
  expect(a.cut.playingId).toBe('nameFlash');
  expect(a.shown.at(-1)!.filming).toBe(true);
  expect(a.cut.openingBlack).toBe(false); // a scene has started: never again, though the host still says yes
  while (a.cut.filming()) a.frame();
  const after = a.shown.length;
  for (let i = 0; i < 5; i++) a.frame();
  expect(a.shown.length).toBe(after); // the black was the first scene's alone: never again, though the host still says yes
  // The run no longer opens on a scene before one starts (a dev page marked Found seen): the black goes, once.
  const b = rig(() => due.now);
  b.frame();
  due.now = false;
  for (let i = 0; i < 4; i++) b.frame();
  expect(b.shown).toEqual([BLACK]);
  expect(b.overlay.hidden).toBe(1);
  // No host answer (or no): nothing shown, nothing hidden, as before, and no black to open panels under.
  for (const c of [rig(), rig(() => false)]) {
    expect(c.cut.openingBlack).toBe(false);
    for (let i = 0; i < 4; i++) c.frame();
    expect([c.shown.length, c.overlay.hidden]).toEqual([0, 0]);
  }
});

test('between two scenes back to back every frame is drawn black, as the opening\'s: one waiting already, or one the story cues as the first ends; a lone scene hands back as ever (R25)', () => {
  const BLACK: OverlayFrame = { letterbox: 0, line: null, fade: 1, flash: 0, card: null, skip: 0, live: null, filming: false };
  /** The rig's frames from here, each read by what the overlay is left showing: a scene, the black, or nothing (play). */
  const watched = (r: ReturnType<typeof rig>, handsOn?: (id: SceneId) => boolean) => {
    let up: OverlayFrame | null = null;
    const { show, hide } = r.overlay;
    Object.assign(r.overlay, { show: (f: OverlayFrame) => show((up = f)), hide: () => ((up = null), hide()) });
    if (handsOn) (r.cut as unknown as { host: { handsOn?(id: SceneId): boolean } }).host.handsOn = handsOn;
    return (before?: () => void): string => {
      before?.();
      r.frame();
      return up === null ? 'play' : up.filming ? 'scene' : up.fade === 1 ? 'black' : 'say';
    };
  };
  scene('gate1', { length: 0.5 });
  scene('gate2', { length: 0.5 });
  // Waiting already (a talk's reply cued both): gate1 ends on a cut; the frame it ends on is black, then gate2's own.
  const q = rig(), qf = watched(q);
  q.cut.play({ id: 'gate1' });
  q.cut.play({ id: 'gate2' });
  q.run(0.45);
  const waiting: string[] = [];
  for (let i = 0; i < 6; i++) waiting.push(qf());
  expect(waiting.join(' ')).toMatch(/^(scene )+black( scene)+$/); // one frame between, black
  expect(q.shown.filter((f) => !f.filming)).toEqual([BLACK]);
  expect([q.done, q.cut.playingId]).toEqual([[['gate1', false]], 'gate2']);
  // Cued by the story as the first ends (Beat.cuesOnEnd, as main's cage opening cued its arrival as its trailer ended): the story hears
  // the end as that frame is drawn and cues on its next step, before the next scene step. The end's frame is black.
  const c = rig(), cf = watched(c, (id) => id === 'gate1');
  c.cut.play({ id: 'gate1' });
  c.run(0.45);
  const cued: string[] = [];
  for (let i = 0; i < 6; i++) cued.push(cf(() => void (c.done.length === 1 && c.cut.playingId === null && c.cut.play({ id: 'gate2' }))));
  expect(cued.join(' ')).toMatch(/^(scene )+black( scene)+$/);
  expect(c.cut.playingId).toBe('gate2');
  // The story said it would, and none came after all: black on the end's frame alone, then the play view.
  const n = rig(), nf = watched(n, () => true);
  n.cut.play({ id: 'gate1' });
  n.run(0.45);
  const none: string[] = [];
  for (let i = 0; i < 6; i++) none.push(nf());
  expect(none.join(' ')).toMatch(/^(scene )+black( play)+$/);
  // A lone scene: the overlay down on the frame it ends, as ever, and no black of its own.
  const lone = rig(), lf = watched(lone, (id) => id === 'gate2');
  lone.cut.play({ id: 'gate1' });
  lone.run(0.45);
  const alone: string[] = [];
  for (let i = 0; i < 6; i++) alone.push(lf());
  expect(alone.join(' ')).toMatch(/^(scene )+play( play)+$/);
  expect(lone.overlay.hidden).toBe(1);
  expect(lone.shown.every((f) => f.filming)).toBe(true);
});

test('a pause on the frames after a scene ends with another due keeps the black until a step of play: then the next scene, or with none the play view (R25, B)', () => {
  scene('gate1', { length: 0.5 });
  scene('gate2', { length: 0.5 });
  for (const comes of [true, false]) {
    const r = rig();
    (r.cut as unknown as { host: { handsOn?(id: SceneId): boolean } }).host.handsOn = (id) => id === 'gate1';
    let up: OverlayFrame | null = null;
    const { show, hide } = r.overlay;
    Object.assign(r.overlay, { show: (f: OverlayFrame) => show((up = f)), hide: () => ((up = null), hide()) });
    const seen = (): string => (up === null ? 'play' : up.filming ? 'scene' : up.fade === 1 ? 'black' : 'say');
    r.cut.play({ id: 'gate1' });
    while (r.done.length === 0) r.frame();
    const frames = [seen()]; // the end's own frame
    // Paused (a lost pointer lock): no step of play, so no startNext and no cue; the frame is still drawn.
    for (let i = 0; i < 10; i++) {
      r.cut.advance(FRAME);
      r.cut.draw();
      frames.push(seen());
    }
    // The step after the pause: the story cues the next scene (or, this time, none), then the draw.
    if (comes) r.cut.play({ id: 'gate2' });
    r.frame();
    frames.push(seen());
    expect(frames, comes ? 'cued' : 'none').toEqual([...Array(11).fill('black'), comes ? 'scene' : 'play']);
  }
});

test('only a scene with a third track waits for your body (R27); one filmed as written starts at once (R29); startedOnBlack says a scene began under the black (R15, R25)', () => {
  const wait = { now: true };
  const hostOf = (r: ReturnType<typeof rig>) => (r.cut as unknown as { host: { waitBody?(): boolean } }).host;
  // As written: it starts though the body is not in.
  const a = rig();
  hostOf(a).waitBody = () => wait.now;
  scene('nameFlash', { length: 0.5 });
  a.cut.play({ id: 'nameFlash' });
  a.frame();
  expect(a.cut.playingId).toBe('nameFlash');
  expect(a.cut.startedOnBlack).toBe(false); // a play frame came before it
  // A third track: it waits while the body is coming, and starts the frame it is not.
  const b = rig();
  hostOf(b).waitBody = () => wait.now;
  scene('found', { length: 0.5, third: { you: [{ t: 0, at: { ref: 'player' } }], camera: [{ t: 0, eye: { ref: 'player', fwd: -3, up: 2.5 }, look: { ref: 'player' } }] } });
  b.cut.play({ id: 'found' });
  for (let i = 0; i < 3; i++) b.frame();
  expect(b.cut.playingId).toBeNull();
  wait.now = false;
  b.frame();
  expect(b.cut.playingId).toBe('found');
  // Under the opening's black (R15), and after the black between two scenes back to back (R25): started on black.
  const o = rig(() => true);
  o.frame();
  o.cut.play({ id: 'nameFlash' });
  o.frame();
  expect([o.cut.playingId, o.cut.startedOnBlack]).toEqual(['nameFlash', true]);
  const q = rig();
  scene('gate1', { length: 0.5 });
  q.cut.play({ id: 'gate1' });
  q.cut.play({ id: 'nameFlash' });
  while (q.cut.playingId !== 'nameFlash') q.frame();
  expect(q.cut.startedOnBlack).toBe(true);
  while (q.cut.filming()) q.frame();
  expect(q.cut.startedOnBlack).toBe(false); // none playing
});

test('cutsceneStep runs on real seconds, stops in a hidden tab, and a skip ends at once', () => {
  expect(cutsceneStep(1, 0.25, 4, false, false)).toEqual({ t: 1.25, done: null });
  expect(cutsceneStep(3.9, 0.25, 4, false, false)).toEqual({ t: 4, done: 'end' }); // never past the end
  expect(cutsceneStep(1, 0.25, 4, false, true)).toEqual({ t: 1, done: null }); // a hidden tab: nothing moves
  expect(cutsceneStep(1, FRAME, 4, true, false)).toEqual({ t: 4, done: 'skip' });
  expect(cutsceneStep(0, 0, 4, false, false)).toEqual({ t: 0, done: null });
  // Through the player: 1 s of frames is 1 s of scene, whatever the game's clock does (it stands still).
  const r = rig();
  const s = scene('gate1', { length: 10, cues: [{ t: 0.5, kind: 'fade', to: 1, over: 1 }] });
  r.cut.play({ id: 'gate1' });
  r.run(1, 0.05);
  const shot = r.cut.advance(0);
  expect(shot).not.toBeNull();
  expect(shot!.fade).toBeCloseTo(sceneFrame(s, 1, r.anchors()).fade, 6); // halfway through the fade: 1 s in
});

test("a camera key with no fov films at the player's own VIEW_FOV", () => {
  const r = rig();
  expect(sceneFrame(scene('gate1'), 1, r.anchors()).cam.fov).toBe(VIEW_FOV);
  expect(sceneFrame(scene('gate2', { camera: [{ t: 0, eye: { ref: 'player' }, look: { ref: 'player', fwd: 5 }, fov: 40 }] }), 1, r.anchors()).cam.fov).toBe(40);
});

test('a scene queued during a talk plays when the talk closes', () => {
  const r = rig();
  r.gate.talking = true;
  r.cut.play({ id: 'gate2' });
  r.run(1);
  expect(r.cut.filming()).toBe(false); // it waits
  r.gate.talking = false;
  r.frame();
  expect(r.cut.filming()).toBe(true);
  // Every other thing a scene waits for holds it the same way (sceneMayStart), and none of them loses it.
  for (const k of ['menuOpen', 'blackout', 'hidden', 'tabHidden'] as const) {
    const q = rig();
    q.gate[k] = true;
    q.cut.play({ id: 'gate3' });
    q.run(0.5);
    expect(q.cut.filming(), k).toBe(false);
    q.gate[k] = false;
    q.frame();
    expect(q.cut.filming(), k).toBe(true);
  }
});

test("a scene played `first` (stage 10, an ending's movie) goes ahead of the scenes waiting, never over the one playing, and none is lost", () => {
  const r = rig();
  scene('gate1', { length: 1 });
  scene('gate2', { length: 1 });
  scene('gate3', { length: 1 });
  r.cut.play({ id: 'gate1' });
  r.frame();
  expect(r.cut.playingId).toBe('gate1');
  r.cut.play({ id: 'gate2' });
  r.cut.play({ id: 'gate3' }, true); // asked for last, and first
  r.run(0.5);
  expect(r.cut.playingId).toBe('gate1'); // the one playing plays on
  r.run(3.5);
  expect(r.done).toEqual([['gate1', false], ['gate3', false], ['gate2', false]]);
  expect(r.cut.filming()).toBe(false);
});

test('two scenes never overlap and neither is lost: the second waits for the first to end', () => {
  const r = rig();
  scene('gate1', { length: 1 });
  scene('gate2', { length: 1 });
  r.cut.play({ id: 'gate1' });
  r.cut.play({ id: 'gate2' });
  r.cut.play({ id: 'gate1' }); // a duplicate while it waits: dropped
  r.frame();
  expect(r.cut.filming()).toBe(true);
  r.run(0.5);
  expect(r.done).toEqual([]);
  r.run(0.6);
  expect(r.done).toEqual([['gate1', false]]);
  r.run(1.2);
  expect(r.done).toEqual([['gate1', false], ['gate2', false]]);
  expect(r.cut.filming()).toBe(false);
});

test('holding Space skips after 0.5 s: the sounds stop, the fov comes back, and the player stands where they were', () => {
  const r = rig();
  const before = { x: r.player.x, z: r.player.z, yaw: r.player.yaw, pitch: r.player.pitch };
  r.cut.play({ id: 'nameFlash' }); // not written here: a placeholder card
  r.frame();
  expect(r.cut.filming()).toBe(true);
  expect(r.shown.at(-1)!.card).toBe('nameFlash');
  r.kit.camera.fov = 40; // as a scene's camera key would leave it (Game's placeCamera)
  r.kit.camera.updateProjectionMatrix();
  r.held.skip = true;
  r.run(CONFIG.SCENES.skipHold - 0.05);
  expect(r.cut.filming()).toBe(true); // not yet
  expect(r.shown.at(-1)!.skip).toBeGreaterThan(0.8); // the ring fills
  r.run(0.1);
  expect(r.cut.filming()).toBe(false);
  expect(r.done).toEqual([['nameFlash', true]]);
  expect(r.audio.hushStory).toHaveBeenCalledOnce();
  expect(r.overlay.hidden).toBe(1);
  expect(r.staged.at(-1)).toBeNull(); // the actors go back to the sim
  expect(r.player).toMatchObject(before); // no endAt: handed back where they stood, looking where they looked
  expect(r.kit.camera.fov).toBe(VIEW_FOV);
  const eye = new THREE.PerspectiveCamera(VIEW_FOV, 1.6, 0.1, 100);
  expect(r.kit.camera.projectionMatrix.elements).toEqual(eye.projectionMatrix.elements);
});

test('watching to the end and skipping hand back at the same spot, and only a skip hushes the story sounds', () => {
  const end = { ref: 'player' as const, fwd: 3, right: 1, turn: Math.PI / 2 };
  const watched = rig(), skipped = rig();
  for (const r of [watched, skipped]) {
    scene('testPass', { length: 2, endAt: end });
    r.cut.play({ id: 'testPass' });
    r.frame();
  }
  const want = resolveAt(end, watched.anchors());
  watched.run(2.1);
  skipped.held.skip = true;
  skipped.run(0.6);
  expect(watched.done).toEqual([['testPass', false]]);
  expect(skipped.done).toEqual([['testPass', true]]);
  for (const r of [watched, skipped]) {
    expect(r.player.x).toBeCloseTo(want.x, 9);
    expect(r.player.z).toBeCloseTo(want.z, 9);
    expect(r.player.yaw).toBeCloseTo(want.yaw, 9);
    expect(r.player.pitch).toBe(0); // moved: looking level
  }
  expect(watched.audio.hushStory).not.toHaveBeenCalled();
  expect(skipped.audio.hushStory).toHaveBeenCalledOnce();
});

test('a scene that ends faded hands back under its black, which clears over HANDBACK_FADE: the world never cuts in', () => {
  const blackStart = (id: SceneId, length = 6) => scene(id, { length, cues: [{ t: 0, kind: 'fade', to: 1, over: 0 }, { t: 3, kind: 'fade', to: 0, over: 1 }] });
  const skipNow = (r: ReturnType<typeof rig>) => {
    r.held.skip = true;
    while (r.cut.filming()) r.frame();
    r.held.skip = false;
  };
  // Skipped in the black: the overlay goes at once, and the black it showed stays over the world, then clears.
  const r = rig();
  blackStart('firstNight');
  r.cut.play({ id: 'firstNight' });
  r.run(0.2);
  expect(r.shown.at(-1)!.fade).toBe(1);
  expect(r.fades).toEqual([]); // nothing over the world while the scene plays: its own fade is the overlay's
  skipNow(r);
  expect(r.overlay.hidden).toBe(1);
  expect(r.fades).toEqual([1]); // the frame the skip lands in: as black as the frame before it
  r.run(HANDBACK_FADE / 2);
  expect(r.fades.at(-1)).toBeCloseTo(0.5, 1);
  r.run(HANDBACK_FADE / 2 + 2 * FRAME);
  expect(r.fades.at(-1)).toBe(0);
  for (let i = 1; i < r.fades.length; i++) expect(r.fades[i]).toBeLessThan(r.fades[i - 1]);
  const calls = r.fades.length;
  r.run(1);
  expect(r.fades).toHaveLength(calls); // cleared: left alone
  // Watched to an end on black: the same.
  const w = rig();
  scene('dawnLost', { length: 2, cues: [{ t: 1, kind: 'fade', to: 1, over: 0.5 }] });
  w.cut.play({ id: 'dawnLost' });
  w.run(2.1);
  expect(w.done).toEqual([['dawnLost', false]]);
  expect(w.fades[0]).toBe(1);
  w.run(HANDBACK_FADE + 2 * FRAME);
  expect(w.fades.at(-1)).toBe(0);
  // A clear end leaves nothing over the world; and a scene that starts under the black is faded up by it too.
  const c = rig();
  c.cut.play({ id: 'nameFlash' });
  c.run(0.3);
  skipNow(c);
  c.run(1);
  expect(c.fades).toEqual([]);
  const q = rig();
  blackStart('gate1');
  q.cut.play({ id: 'gate1' });
  q.cut.play({ id: 'gate2' });
  q.run(0.2);
  skipNow(q);
  q.frame(); // gate2 starts at once
  expect(q.cut.filming()).toBe(true);
  q.run(HANDBACK_FADE + 2 * FRAME);
  expect(q.fades.at(-1)).toBe(0);
  expect(q.fades.length).toBeGreaterThan(HANDBACK_FADE / FRAME - 2);
});

test("a throw from the story's onDone is the story's: the scene ends once, the player is handed back, and the frames draw on", () => {
  const r = rig();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const end = { ref: 'player' as const, fwd: 2 };
  scene('testPass', { length: 1, endAt: end });
  scene('welcome', { length: 1 });
  const want = resolveAt(end, r.anchors());
  let calls = 0;
  r.cut.onDone = () => {
    calls++;
    throw new Error('the story broke');
  };
  r.cut.play({ id: 'testPass' });
  r.cut.play({ id: 'welcome' });
  expect(() => r.run(1.2)).not.toThrow(); // watched to its end
  expect(calls).toBe(1); // once: never run again as a scene that "could not be placed"
  expect(error).toHaveBeenCalledOnce();
  expect(warn).not.toHaveBeenCalled();
  expect(r.audio.hushStory).not.toHaveBeenCalled(); // a watched end, not a skip
  expect(r.player).toMatchObject({ x: want.x, z: want.z, yaw: want.yaw });
  expect(r.overlay.hidden).toBe(0); // the next scene was waiting: the frame between is drawn black, the overlay kept (R25)
  expect(r.cut.filming()).toBe(true); // the next scene still comes
  expect(() => r.frame()).not.toThrow();
  r.held.skip = true;
  expect(() => r.run(0.6)).not.toThrow(); // and a skip that throws the same way
  expect(calls).toBe(2);
  expect(r.audio.hushStory).toHaveBeenCalledOnce();
  expect(r.cut.filming()).toBe(false);
  expect(r.cut.advance(FRAME)).toBeNull();
});

// --- The layout by the skip ring (styles.css; Node has no layout engine, so the rules' own lengths are worked out at
// the sizes that matter, and the real rects were checked in headless Chromium: task report, fix round 1) ---------------

const css = STYLES;
const { depth: cssAt } = cssDepth(css);

/**
 * The declarations of every top-level rule with exactly this selector, later ones over earlier (as tests/ui/dialogueLayout).
 * A rule with that selector inside a block (a media query) is refused: the sizes below hold only for rules at every size.
 */
function rule(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{`, 'gm');
  let found = 0;
  for (const m of css.matchAll(head)) {
    expect(cssAt[m.index], `${selector} at the top level`).toBe(0);
    found++;
    const body = css.slice(m.index + m[0].length, css.indexOf('}', m.index));
    for (const d of body.split(';')) {
      const [k, v] = d.split(/:(.+)/).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  expect(found, `a rule for ${selector}`).toBeGreaterThan(0);
  return out;
}

/** A length in px: calc(), max() and var() worked out with `vars` (a var it is not given takes its fallback; the safe areas are 0). */
function px(value: string, vars: Record<string, number>): number {
  const js = value
    .replace(/var\((--[\w-]+)(?:,\s*([^)]*))?\)/g, (_, name: string, fallback?: string) => `${vars[name] ?? (name.startsWith('--safe-') ? 0 : parseFloat(fallback ?? 'NaN'))}px`)
    .replace(/calc\(/g, '(')
    .replace(/max\(/g, 'Math.max(')
    .replace(/(-?\d+(?:\.\d+)?)px/g, '$1');
  expect(js.replaceAll('Math.max', ''), value).toMatch(/^[\d\s.+\-*(),]*$/); // nothing but numbers and sums left
  return Function(`return ${js}`)() as number;
}

/** The phones and tablets a scene must work on, landscape, in CSS px. */
const SIZES = [[568, 320], [667, 375], [1024, 768], [1366, 1024]] as const;
/** How far up the subtitle rows reach, px from the bottom (Game measures it): none, one row, a long line, a long line and a live row, and more. */
const REACH = [0, 24, 52, 70, 125, 200, 320];

test('the touch Skip target always covers the skip ring, and no subtitle row ever runs under the ring, at every size', () => {
  const ring = rule('.cutscene-skip'), dot = rule('.cutscene-skip-ring'), target = rule('.touch.touch-filming > .touch-skip');
  const ringH = parseFloat(dot.height), ringW = parseFloat(dot.width), gap = parseFloat(ring.gap);
  /** Room the target leaves left of the ring for the touch label ("Hold Skip", about 60px at 11px; measured in Chromium). */
  const LABEL_ROOM = 100;
  for (const [w, h] of SIZES) {
    const bar = letterboxPx(h, CONFIG.SCENES.letterbox);
    for (const reach of REACH) {
      const vars = { '--cutscene-bar': bar, '--cutscene-subs': reach };
      const at = `${w}x${h}, rows reaching ${reach}px`;
      // The ring's box (its label beside it) and the target's, as px from the bottom and from the right.
      const r = { bottom: px(ring.bottom, vars), right: px(ring.right, vars) };
      const t = { bottom: px(target.bottom, vars), right: px(target.right, vars), height: parseFloat(target.height), width: parseFloat(target.width) };
      expect(t.bottom, at).toBeLessThanOrEqual(r.bottom);
      expect(t.bottom + t.height, at).toBeGreaterThanOrEqual(r.bottom + ringH);
      expect(t.right, at).toBeLessThanOrEqual(r.right);
      expect(t.right + t.width, at).toBeGreaterThanOrEqual(r.right + ringW + gap + LABEL_ROOM);
      // The rows end below the ring, whatever they say: it rises over them.
      expect(r.bottom, at).toBeGreaterThanOrEqual(reach + 6);
      if (reach <= h / 2) expect(r.bottom + ringH, at).toBeLessThan(h); // on screen for rows up to half its height
      // With short rows it keeps the overlay's own place, just over the lower bar.
      if (reach <= Math.max(bar, 52)) expect(r.bottom, at).toBe(Math.max(bar, 52) + 6);
    }
  }
});

test('a skip hold never carries into the next scene, nor a hold begun before a scene starts', () => {
  const r = rig();
  scene('gate1', { length: 5 });
  scene('gate2', { length: 5 });
  r.cut.play({ id: 'gate1' });
  r.cut.play({ id: 'gate2' });
  r.frame();
  r.held.skip = true;
  r.run(0.6);
  expect(r.done).toEqual([['gate1', true]]);
  r.frame(); // the next scene starts with the key still down
  expect(r.cut.filming()).toBe(true);
  r.run(1.5);
  expect(r.done).toEqual([['gate1', true]]); // the same hold does not skip it
  expect(r.shown.at(-1)!.skip).toBe(0);
  r.held.skip = false;
  r.frame();
  r.held.skip = true;
  r.run(0.6);
  expect(r.done).toEqual([['gate1', true], ['gate2', true]]); // let go and held again: it skips

  const early = rig(); // Space held before the scene comes
  scene('gate3', { length: 5 });
  early.held.skip = true;
  early.run(1);
  early.cut.play({ id: 'gate3' });
  early.run(1);
  expect(early.cut.filming()).toBe(true);
  expect(early.done).toEqual([]);
});

test('sound cues play once each through audio.story, placed when they have an `at`; a skip plays none of the rest', () => {
  const r = rig();
  scene('rescueFound', {
    length: 6,
    cues: [
      { t: 0, kind: 'sound', id: 'chains' },
      { t: 1, kind: 'sound', id: 'bell', at: { ref: 'player', fwd: 2 } },
      { t: 4, kind: 'sound', id: 'horn' },
    ],
  });
  r.cut.play({ id: 'rescueFound' });
  r.run(1.5);
  const bell = resolveAt({ ref: 'player', fwd: 2 }, r.anchors());
  expect(r.audio.story.mock.calls).toEqual([['chains', undefined], ['bell', { x: bell.x, z: bell.z }]]);
  r.run(1);
  expect(r.audio.story).toHaveBeenCalledTimes(2);
  r.held.skip = true;
  r.run(0.6);
  expect(r.done).toEqual([['rescueFound', true]]);
  expect(r.audio.story).toHaveBeenCalledTimes(2); // the horn at 4 s never sounds

  const last = rig(); // a cue at the very end still plays when the scene runs out
  scene('dawnSafe', { length: 1, cues: [{ t: 1, kind: 'sound', id: 'horn' }] });
  last.cut.play({ id: 'dawnSafe' });
  last.run(1.2);
  expect(last.audio.story.mock.calls).toEqual([['horn', undefined]]);
});

test("the actors are staged on the scene layer, and the people's anchors are frozen when the scene starts", () => {
  const r = rig();
  const from = r.npcs.get('rook')!;
  scene('council', {
    length: 6,
    cast: [{ who: 'rook', at: { ref: { npc: 'rook' } } }],
    marks: [{ who: 'rook', t: 0, to: { ref: { npc: 'rook' }, fwd: 3 }, then: 'talk' }],
    camera: [{ t: 0, eye: { ref: 'player' }, look: { ref: { npc: 'rook' } } }],
  });
  r.cut.play({ id: 'council' });
  r.frame();
  // Rook's spot as the people now say it follows him on stage: the scene must not chase it.
  r.npcs.set('rook', { x: from.x + 50, z: from.z, yaw: 0 });
  r.run(1);
  const pose = r.staged.at(-1)!.find((p) => p.id === 'rook')!;
  const walked = ACTOR_SPEED * (1 + FRAME); // a second and a frame of walking
  expect(Math.hypot(pose.x - from.x, pose.z - from.z)).toBeCloseTo(walked, 1);
  expect(pose.motion).toBe('walk');
  r.run(3);
  expect(r.staged.at(-1)!.find((p) => p.id === 'rook')).toMatchObject({ motion: 'talk' });
  expect(r.anchors).toHaveBeenCalledOnce(); // read once, at the start
});

test("a scene tells the story it started, and as it ends where its actors stand, watched or skipped (C28's hold)", () => {
  for (const skip of [false, true]) {
    const r = rig();
    const from = r.npcs.get('rook')!;
    scene('council', {
      length: 6,
      cast: [{ who: 'rook', at: { ref: { npc: 'rook' } } }],
      marks: [{ who: 'rook', t: 0, to: { ref: { npc: 'rook' }, fwd: 3 }, then: 'talk' }],
    });
    const started: SceneId[] = [];
    const ended: SceneFrame['actors'][] = [];
    r.cut.onStart = (id) => void started.push(id);
    r.cut.onDone = (_id, _skipped, at) => void ended.push(at);
    r.cut.play({ id: 'council' });
    expect(r.cut.actors()).toBeNull();
    r.frame();
    expect(started).toEqual(['council']);
    expect(r.cut.playingId).toBe('council');
    expect(r.cut.actors()?.map((a) => a.who)).toEqual(['rook']);
    r.held.skip = skip;
    r.run(skip ? CONFIG.SCENES.skipHold + 0.1 : 6.1);
    expect(r.cut.filming()).toBe(false);
    expect(r.cut.actors()).toBeNull();
    // Where the scene's last frame stands him, skipped or not: 3 m on from where he was, talking.
    expect(ended).toHaveLength(1);
    const [rook] = ended[0];
    expect(rook).toMatchObject({ who: 'rook', motion: 'talk' });
    expect(Math.hypot(rook.x - from.x, rook.z - from.z)).toBeCloseTo(3, 1);
  }
});

test("`{name}` is filled in every subtitle the overlay shows, in the real welcome and Ivo's homecoming", () => {
  const CROWD: NpcId[] = ['tamsin', 'kit', 'fen', 'bram', 'juno'];
  const site = { site: { x: SPAWN.x, z: SPAWN.z - 6, yaw: Math.PI / 2 }, crowd: CROWD };
  for (const real of [ACT1_SCENES.welcome!, ACT2_SCENES.rescueHome!]) {
    const r = rig();
    written.set(real.id, real);
    const named = real.lines.map((l) => l.text).filter((t) => t.includes('{name}'));
    expect(named.length, `${real.id} says the name`).toBeGreaterThan(0);
    r.cut.play({ id: real.id, site });
    r.run(real.length + 0.5);
    expect(r.done, real.id).toEqual([[real.id, false]]); // watched to its end
    const texts = new Set(r.shown.flatMap((f) => [f.line?.text, f.live?.text, f.card ?? undefined]).filter((t) => t !== undefined));
    for (const t of named) expect([...texts], real.id).toContain(withName(t, 'Ash'));
    expect([...texts].filter((t) => t.includes('{')), real.id).toEqual([]);
  }
});

test('a card and a say line are filled too, and before a name is set the fallback stands in', () => {
  const r = rig();
  scene('gate1', { length: 3, lines: [{ t: 0, who: 'rook', text: 'Over here, {name}.' }], cues: [{ t: 0, kind: 'card', text: 'The day {name} came', for: 3 }] });
  r.cut.play({ id: 'gate1' });
  r.run(0.5);
  expect(r.shown.at(-1)).toMatchObject({ line: { who: 'Rook', text: 'Over here, Ash.' }, card: 'The day Ash came' });
  r.cut.say('mara', 'Morning, {name}.');
  r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)!.live).toEqual({ who: 'Mara', text: 'Morning, Ash.' });
  r.name.now = null; // no name yet: the fallback, never the braces
  r.cut.say('mara', 'Morning, {name}.');
  r.frame();
  expect(r.shown.at(-1)).toMatchObject({ line: { text: withName('Over here, {name}.', null) }, card: withName('The day {name} came', null) });
  expect(r.shown.at(-1)!.live!.text).toBe(withName('Morning, {name}.', null));
  expect(JSON.stringify(r.shown.at(-1))).not.toContain('{name}');
});

test("the story's say line goes up on its own strip, for as long as it takes to read, beside a scene or without one", () => {
  const r = rig();
  r.cut.say('rook', 'The cookhouse. Two meals a day.');
  r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)).toMatchObject({ letterbox: 0, line: null, live: { who: 'Rook', text: 'The cookhouse. Two meals a day.' } });
  expect(r.shown.at(-1)!.filming).toBe(false); // no scene: nothing to skip, so no skip hint
  const read = readFor('The cookhouse. Two meals a day.');
  for (let t = FRAME; t < read - FRAME; t += FRAME) r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)!.live).not.toBeNull();
  const hidden = r.overlay.hidden;
  r.cut.draw(0, 2 * FRAME); // read: it goes, and the overlay with it
  expect(r.overlay.hidden).toBe(hidden + 1);
  r.cut.draw(0, FRAME);
  expect(r.overlay.hidden).toBe(hidden + 1); // and nothing more after
  // Beside a scene's own subtitle, on the scene's frame; the player's name for `you`.
  scene('welcome', { length: 4, lines: [{ t: 0, who: 'rook', text: 'Easy.' }] });
  r.cut.play({ id: 'welcome' });
  r.cut.startNext();
  r.cut.advance(FRAME);
  r.cut.say(null, 'Somewhere, a bell.');
  r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)).toMatchObject({ line: { who: 'Rook', text: 'Easy.' }, live: { who: null, text: 'Somewhere, a bell.' }, filming: true });
});

test("unsay takes the story's say line down at once, as a cut does: with no scene its strip is hidden on the next frame, beside a scene only the scene's own subtitle is left, and a line said after it stands (NF-3)", () => {
  const r = rig();
  r.cut.say('mara', "That's far enough.");
  r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)!.live).toEqual({ who: 'Mara', text: "That's far enough." });
  const hidden = r.overlay.hidden, shown = r.shown.length;
  r.cut.unsay();
  r.cut.draw(0, FRAME);
  expect([r.overlay.hidden, r.shown.length]).toEqual([hidden + 1, shown]); // gone, with most of it still to read
  r.cut.unsay(); // with nothing up, nothing
  r.cut.draw(0, FRAME);
  expect([r.overlay.hidden, r.shown.length]).toEqual([hidden + 1, shown]);
  // A line said after it is its own: up for its whole time.
  r.cut.say('rook', 'The cookhouse. Two meals a day.');
  for (let t = 0; t < readFor('The cookhouse. Two meals a day.') - 2 * FRAME; t += FRAME) r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)!.live).toEqual({ who: 'Rook', text: 'The cookhouse. Two meals a day.' });
  expect(r.overlay.hidden).toBe(hidden + 1);
  // Beside a scene, the scene's own subtitle is not the story's to take down.
  scene('welcome', { length: 4, lines: [{ t: 0, who: 'rook', text: 'Easy.' }] });
  r.cut.play({ id: 'welcome' });
  r.cut.startNext();
  r.cut.advance(FRAME);
  r.cut.say(null, 'Somewhere, a bell.');
  r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)).toMatchObject({ line: { who: 'Rook', text: 'Easy.' }, live: { who: null, text: 'Somewhere, a bell.' } });
  r.cut.unsay();
  r.cut.draw(0, FRAME);
  expect(r.shown.at(-1)).toMatchObject({ line: { who: 'Rook', text: 'Easy.' }, live: null, filming: true });
});

test('the overlay gets the frame as it is: the letterbox as eased, the speakers by name, the skip ring', () => {
  const r = rig();
  const s = scene('welcome', {
    length: 6,
    lines: [
      { t: 0, who: 'you', text: 'Where is this?' },
      { t: 2, who: 'rook', text: "Easy. You're all right." },
      { t: 4, who: null, text: 'Somewhere, a bell.' },
    ],
  });
  r.cut.play({ id: 'welcome' });
  r.run(0.2);
  const at = (t: number) => sceneFrame(s, t, r.anchors());
  expect(r.shown.at(-1)).toMatchObject({ line: { who: 'Ash', text: 'Where is this?' }, live: null, skip: 0, card: null });
  expect(r.shown.at(-1)!.letterbox).toBeCloseTo(at(0.2).letterbox, 6); // straight through: the scene eased it
  r.run(2);
  expect(r.shown.at(-1)!.line).toEqual({ who: npcDef('rook').name, text: "Easy. You're all right." });
  r.name.now = null;
  r.run(2);
  expect(r.shown.at(-1)!.line).toEqual({ who: null, text: 'Somewhere, a bell.' });
});

test("storyCage reads the cage's states from the scene's cues: shut, rising to the next cage cue, open", () => {
  const s = scene('found', {
    length: 9,
    cues: [
      { t: 0, kind: 'prop', id: 'cage', state: 'shut' },
      { t: 1, kind: 'prop', id: 'cage', state: 'rising' },
      { t: 5, kind: 'prop', id: 'cage', state: 'open' },
    ],
  });
  expect(storyCage(s, 0.5)).toEqual({ lift: 0, hatch: 0 });
  expect(storyCage(s, 1)).toEqual({ lift: 0, hatch: 0 });
  expect(storyCage(s, 3)!.lift).toBeCloseTo(0.5, 9); // halfway to the next cage cue, eased
  expect(storyCage(s, 2)!.lift).toBeLessThan(0.25); // it eases out of the bottom
  expect(storyCage(s, 4.999)!.lift).toBeGreaterThan(0.999);
  expect(storyCage(s, 5)).toEqual({ lift: 1, hatch: 0 }); // up: the leaves start sliding apart
  expect(storyCage(s, 5 + CONFIG.CAGE.hatch / 2)!.hatch).toBeCloseTo(0.5, 9);
  expect(storyCage(s, 5 + CONFIG.CAGE.hatch)).toEqual({ lift: 1, hatch: 1 });
  // A scene that starts with it open has it open from the first frame; one with no cage cue leaves the cage alone.
  const open = scene('welcome', { cues: [{ t: 0, kind: 'prop', id: 'cage', state: 'open' }] });
  expect(storyCage(open, 0)).toEqual({ lift: 1, hatch: 1 });
  expect(storyCage(scene('firstNight'), 1)).toBeNull();
  // A rise with no cage cue after it reaches the ground at the scene's end.
  const lone = scene('gate4', { length: 4, cues: [{ t: 0, kind: 'prop', id: 'cage', state: 'rising' }] });
  expect(storyCage(lone, 2)!.lift).toBeCloseTo(0.5, 9);
});

test('storyCage: a rising cue with `over` keeps easing the lift through an open cue that comes before its end, and the hatch slides from the open cue', () => {
  const s = scene('found', {
    length: 10,
    cues: [
      { t: 0, kind: 'prop', id: 'cage', state: 'shut' },
      { t: 2, kind: 'prop', id: 'cage', state: 'rising', over: 6 },
      { t: 5, kind: 'prop', id: 'cage', state: 'open' },
    ],
  });
  const ease = (u: number) => u * u * (3 - 2 * u);
  // The lift is the one ease from 2 to 8 s, whatever the open cue at 5 does: no jump across it.
  for (const t of [2.5, 4, 4.999, 5, 5.001, 6, 7.9]) expect(storyCage(s, t)!.lift, `t ${t}`).toBeCloseTo(ease((t - 2) / 6), 9);
  expect(Math.abs(storyCage(s, 5.001)!.lift - storyCage(s, 4.999)!.lift)).toBeLessThan(0.01);
  expect(storyCage(s, 5)!.lift).toBeLessThan(1); // the car is still rising as the hatch starts to part
  expect(storyCage(s, 8)!.lift).toBe(1);
  expect(storyCage(s, 9.5)!.lift).toBe(1);
  // The hatch is shut while rising before the open cue, and slides from the open cue itself.
  expect(storyCage(s, 4.999)!.hatch).toBe(0);
  expect(storyCage(s, 5)!.hatch).toBe(0);
  expect(storyCage(s, 5 + CONFIG.CAGE.hatch / 2)!.hatch).toBeCloseTo(0.5, 9);
  expect(storyCage(s, 5 + CONFIG.CAGE.hatch)!.hatch).toBe(1);
  // An `over` that ends before the open cue is just a finished rise: the open cue finds the car up.
  const early = scene('found', {
    length: 10,
    cues: [
      { t: 2, kind: 'prop', id: 'cage', state: 'rising', over: 2 },
      { t: 6, kind: 'prop', id: 'cage', state: 'open' },
    ],
  });
  expect(storyCage(early, 3)!.lift).toBeCloseTo(0.5, 9);
  expect(storyCage(early, 5)).toEqual({ lift: 1, hatch: 0 }); // up, waiting, still shut
  expect(storyCage(early, 6)).toEqual({ lift: 1, hatch: 0 });
  // Without `over`, a rise still runs to the next cage cue and an open cue still snaps to the top (the cases above).
});

test.each(['liftDown', 'liftUp'] as const)('%s actually draws the shaft, passes the observation room and opens onto the destination', (id) => {
  const r = rig(), down = id === 'liftDown';
  const end = down ? { ...BOTTOM, yaw: 0 } : LIFT_OUT;
  Object.assign(r.player, end);
  written.set(id, LIFT_SCENES[id]);
  r.cut.play({ id });
  const shaft = r.kit.scene.getObjectByName('shaft')!;
  const first = r.frame(0.4)!;
  expect(shaft.visible).toBe(true);
  const car = r.kit.scene.getObjectByName('liftCabin')!;
  expect(car.visible).toBe(true);
  expect(first.cam.y - car.position.y).toBeGreaterThan(1);
  r.run(3.1);
  const lab = r.frame(0.05)!;
  expect(lab.cam.y).toBeCloseTo(-22.7, 0);
  expect(Math.abs(lab.cam.lookX - shaft.position.x)).toBeLessThan(0.6);
  expect(lab.cam.lookZ - shaft.position.z).toBeGreaterThan(1.9);
  expect(car.position.y).toBeCloseTo(-24.25, 0);
  expect(r.audio.story.mock.calls.map(([sound]) => sound).filter((s) => s === 'cageLift')).toHaveLength(1);
  r.run(3.9);
  const door = r.frame()!;
  expect(r.audio.story.mock.calls.map(([sound]) => sound)).toEqual(['cageLift', 'liftDoors']);
  expect(shaft.visible).toBe(false);
  expect(door.fade).toBe(0);
  expect(door.cam.x).toBeCloseTo(end.x);
  expect(Math.abs(door.cam.z - end.z)).toBeLessThan(1);
  if (down) expect(door.props).toContainEqual(expect.objectContaining({ id: 'burrow', state: 'on', x: BOTTOM.x }));
  r.run(0.7);
  expect(r.done).toEqual([[id, false]]);
  expect(r.player).toMatchObject({ ...end, pitch: 0 });
  expect(car.visible).toBe(false);
  r.cut.dispose();
  expect(r.kit.scene.getObjectByName('liftCabin')).toBeUndefined();
});

test.each([false, true])('the deck runs one way, brakes, then changes sets behind the closed doors (up %s)', (up) => {
  const s = LIFT_SCENES[up ? 'liftUp' : 'liftDown']!, r = rig();
  const anchors = { ...r.anchors(), player: up ? { ...LIFT_OUT } : { ...BOTTOM, yaw: 0 } };
  let y = up ? LOW_DECK : TOP_DECK;
  for (let i = 0; i < 60 * LANDING; i++) {
    const t = i / 60, next = deckHeight(up, t);
    expect((next - y) * (up ? 1 : -1)).toBeGreaterThanOrEqual(-1e-9);
    y = next;
    const { cam } = sceneFrame(s, t, anchors);
    expect(cam.y - y).toBeGreaterThan(1.2);
    expect(cam.y).toBeLessThan(0);
  }
  expect(deckHeight(up, BRAKE)).toBeCloseTo(up ? TOP_DECK : LOW_DECK);
  expect(y).toBeCloseTo(deckHeight(up, BRAKE));
  const before = sceneFrame(s, LANDING - 0.001, anchors).cam;
  const after = sceneFrame(s, LANDING, anchors).cam;
  expect(before.y - y).toBeCloseTo(after.y);
  expect(before.fov).toBe(after.fov);
  expect(after.z).toBeCloseTo(anchors.player.z + Math.cos(anchors.player.yaw) * 1.55);
  r.cut.dispose();
});

test('climbing the escape ladder films the shaft without summoning a second car and can be skipped', () => {
  const r = rig();
  Object.assign(r.player, LIFT_OUT);
  written.set('liftClimb', LIFT_SCENES.liftClimb);
  r.cut.play({ id: 'liftClimb' });
  const first = r.frame(0.3)!;
  expect(first.cam.lookX).toBeLessThan(first.cam.x);
  expect(r.kit.scene.getObjectByName('shaft')?.visible).toBe(true);
  expect(r.kit.scene.getObjectByName('liftCabin')?.visible).toBe(false);
  r.run(4.5);
  expect(r.frame()!.cam.y).toBeGreaterThan(first.cam.y);
  r.held.skip = true;
  r.run(CONFIG.SCENES.skipHold + 0.1);
  expect(r.done).toEqual([['liftClimb', true]]);
  expect(r.player).toMatchObject({ ...LIFT_OUT, pitch: 0 });
  expect(r.kit.scene.getObjectByName('shaft')?.visible).toBe(false);
  r.cut.dispose();
});

test("the shaft shows under the cage for its cue, its lamps riding with the cage and burning at the scene's lights, and goes after", () => {
  const r = rig();
  scene('found', {
    length: 6,
    cues: [
      { t: 0, kind: 'lights', level: 0.2, over: 0 },
      { t: 0, kind: 'prop', id: 'shaft', state: 'on', at: { ref: 'player' } },
      { t: 0, kind: 'prop', id: 'cage', state: 'shut', at: { ref: 'player' } },
      { t: 1, kind: 'prop', id: 'cage', state: 'rising', at: { ref: 'player' } },
      { t: 3, kind: 'prop', id: 'cage', state: 'open', at: { ref: 'player' } },
      { t: 3, kind: 'lights', level: 1, over: 0 },
      { t: 4, kind: 'prop', id: 'shaft', state: 'off', at: { ref: 'player' } },
    ],
  });
  const shaft = r.kit.scene.getObjectByName('shaft')!;
  expect(shaft).toBeDefined();
  expect(shaft.visible).toBe(false); // hidden until a scene shows it
  const walls = shaft.getObjectByName('shaftWalls') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  const lamps = shaft.getObjectByName('shaftLamps')!;
  r.cut.play({ id: 'found' });
  r.run(0.5);
  expect(shaft.visible).toBe(true);
  expect(shaft.position.toArray()).toEqual(r.cage.position.toArray()); // in the hatch's own frame, as the cage is
  expect(shaft.quaternion.angleTo(r.cage.quaternion)).toBeCloseTo(0, 9);
  const dim = walls.material.color.r;
  const lowLamps = lamps.position.y;
  expect(r.cage.storyPose).toHaveBeenLastCalledWith(0, 0);
  r.run(2); // 2.5 s: most of the way up, eased
  expect(lamps.position.y).toBeGreaterThan(lowLamps);
  expect(r.cage.storyPose.mock.calls.at(-1)![0]).toBeGreaterThan(0.5);
  r.run(1); // 3.5 s: the lights up
  expect(walls.material.color.r).toBeGreaterThan(dim);
  expect(walls.material.color.r).toBeCloseTo(1, 6); // the lights at 1: the lamps burn full (the cues are their flicker)
  r.run(1); // 4.5 s: the shaft's cue says off
  expect(shaft.visible).toBe(false);
  r.held.skip = true;
  r.run(0.6);
  expect(r.cut.filming()).toBe(false);
  expect(shaft.visible).toBe(false);
  r.cut.dispose();
  expect(r.kit.scene.getObjectByName('shaft')).toBeUndefined();
});

test("while a scene films the ears are at its eye, put there before the frame's sounds, and handed back however it ends (RN-1)", () => {
  /** A scene filmed 40 m in front of the player, looking back at them, with a sound by the lens on its first frame. */
  const far = (id: SceneId): Scene =>
    scene(id, {
      length: 2,
      camera: [{ t: 0, eye: { ref: 'player', fwd: 40 }, look: { ref: 'player' } }],
      cues: [{ t: 0, kind: 'sound', id: 'slab', at: { ref: 'player', fwd: 38 } }],
    });
  const r = rig();
  far('gate1');
  const order: string[] = [];
  r.audio.filmFrom.mockImplementation((eye: unknown) => void order.push(eye ? 'eye' : 'player'));
  r.audio.story.mockImplementation(() => void order.push('sound'));
  r.cut.play({ id: 'gate1' });
  expect(r.audio.filmFrom).not.toHaveBeenCalled(); // waiting its turn: the ears are the player's
  r.frame();
  expect(order).toEqual(['eye', 'sound']);
  const eye = r.audio.filmFrom.mock.calls[0][0] as { x: number; z: number; yaw: number };
  expect(eye.x).toBeCloseTo(SPAWN.x + Math.sin(0.3) * 40, 6);
  expect(eye.z).toBeCloseTo(SPAWN.z - Math.cos(0.3) * 40, 6);
  expect(Math.cos(eye.yaw - (0.3 + Math.PI))).toBeCloseTo(1, 6); // facing the way the lens looks: back at the player
  r.frame();
  expect(order).toEqual(['eye', 'sound', 'eye']); // every frame it films, as the camera moves
  r.run(2);
  expect(r.cut.filming()).toBe(false);
  expect(order.at(-1)).toBe('player'); // watched to its end
  expect(order.filter((o) => o === 'player')).toHaveLength(1);
  r.run(0.5);
  expect(order.filter((o) => o === 'player')).toHaveLength(1); // and nothing more is told with no scene playing

  const skipped = rig();
  far('gate2');
  skipped.cut.play({ id: 'gate2' });
  skipped.frame();
  skipped.held.skip = true;
  skipped.run(CONFIG.SCENES.skipHold + 0.1);
  expect(skipped.cut.filming()).toBe(false);
  expect(skipped.audio.filmFrom).toHaveBeenLastCalledWith(null);

  const away = rig(); // the run put away mid-scene: the engine outlives it
  far('gate3');
  away.cut.play({ id: 'gate3' });
  away.frame();
  expect(away.audio.filmFrom).not.toHaveBeenLastCalledWith(null);
  away.cut.dispose();
  expect(away.audio.filmFrom).toHaveBeenLastCalledWith(null);

  const lost = rig(); // it cannot be placed: ended at once, and the ears are the player's
  scene('gate4', { camera: [{ t: 0, eye: { ref: 'site' }, look: { ref: 'player' } }] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  lost.cut.play({ id: 'gate4' });
  lost.frame();
  expect(lost.cut.filming()).toBe(false);
  expect(lost.audio.filmFrom.mock.calls).toEqual([[null]]);
});

test("the other props go to the story's view while a scene plays, and leave with it", () => {
  const r = rig();
  const applied: string[][] = [];
  r.cut.setProps({ apply: (p) => void applied.push(p.map((v) => `${v.id}:${v.state}`)) });
  scene('cacheSettle', {
    length: 2,
    cues: [
      { t: 0, kind: 'prop', id: 'slab', state: 'shut', at: { ref: 'player', fwd: 2 } },
      { t: 0, kind: 'prop', id: 'shaft', state: 'off', at: { ref: 'player' } },
      { t: 0, kind: 'prop', id: 'cage', state: 'open', at: { ref: 'player' } },
    ],
  });
  r.cut.play({ id: 'cacheSettle' });
  r.run(0.5);
  expect(applied.at(-1)).toEqual(['slab:shut']); // the shaft and the cage are the player's own
  r.run(2);
  expect(applied.at(-1)).toEqual([]);
  r.cut.setProps(null);
  r.cut.play({ id: 'cacheSettle' });
  expect(() => r.run(0.5)).not.toThrow();
});

test("a scene whose anchors can't be placed ends at once as skipped, and never strands the run", () => {
  const r = rig();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  scene('gate1', { camera: [{ t: 0, eye: { ref: 'gate' }, look: { ref: 'gate', fwd: 4 } }] });
  r.cut.play({ id: 'gate1' });
  expect(() => r.run(0.2)).not.toThrow();
  expect(r.cut.filming()).toBe(false);
  expect(r.done).toEqual([['gate1', true]]);
  expect(warn).toHaveBeenCalledOnce();
  // With its site point passed, the same scene plays.
  r.cut.play({ id: 'gate1', site: { gate: { x: SPAWN.x, z: SPAWN.z - 8, yaw: 0 } } });
  r.run(0.2);
  expect(r.cut.filming()).toBe(true);
});

test('Alt+C plays the next of SCENE_IDS, round and round; Alt+X steps the story once it is wired', () => {
  const keys = new Map<string, () => void>();
  const debug = { addKey: (k: string, _label: string, fn: () => void) => void keys.set(k, fn) };
  const played: SceneId[] = [], toasts: string[] = [];
  const host = {
    ui: { notify: (t: string) => void toasts.push(t) }, cutscene: { play: (c: { id: SceneId }) => void played.push(c.id) },
    runnerDebug: {},
  } as unknown as DebugHost;
  addDebugKeys(debug as never, host);
  for (let i = 0; i < SCENE_IDS.length + 1; i++) keys.get('Alt+C')!();
  expect(played).toEqual([...SCENE_IDS, SCENE_IDS[0]]);
  expect(toasts[0]).toBe(`Scene: ${SCENE_IDS[0]} (debug)`);
  keys.get('Alt+X')!();
  expect(toasts.at(-1)).toBe('No story to step yet (debug)');
  (host as { story?: { nextMission(): string } }).story = { nextMission: () => 'Mission done: arrival (debug)' };
  keys.get('Alt+X')!();
  expect(toasts.at(-1)).toBe('Mission done: arrival (debug)');
});

// --- The people's stage (PeopleSystem.stage) ---------------------------------------------------------------------

const figures = (): CharacterKit => ({
  bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants']))])),
  clips: new Map<Motion, THREE.AnimationClip>((['idle', 'sit', 'talk'] as const).map((m) => [m, new THREE.AnimationClip(m, 1, [])])),
});

class Panel implements TalkPanel {
  isOpen = false;
  onChoose: (shown: number) => void = () => {};
  onClose: () => void = () => {};
  open(): void {
    this.isOpen = true;
  }
  close(): void {
    this.isOpen = false;
  }
}

async function crowd() {
  const tp: TimePoint = { day: 2, phase: 'day', t: 30 };
  const panel = new Panel();
  const host: PeopleHost = {
    seed: 4, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 130), characters: Promise.resolve(figures()),
    compile: () => Promise.resolve(), timePoint: () => tp, timeScale: () => 1, tier: () => 'high', player: { x: 1e6, z: 1e6, pitch: 0 }, people: livePeople(newPeople()),
    dialogue: panel, audio: { murmur: () => {}, hush: () => {} }, notify: () => {}, touch: () => false, freeLock: () => {}, requestLock: () => {},
    journalOpen: () => false,
  };
  const people = new PeopleSystem(host);
  await new Promise((r) => setTimeout(r, 0));
  const step: StepFrame = { dt: 0, tp, jumped: false, input: {} as StepFrame['input'], player: { x: 1e6, z: 1e6 } as StepFrame['player'], target: null };
  people.step(step);
  return { people, panel, step };
}

test('a staged runner at the gate can be talked to, though the sim leaves them out', async () => {
  const { people, panel, step } = await crowd();
  people.sim.absent = (id) => id === 'mara'; // kept out, as Phase 3 keeps a runner out (or the rescue keeps Ivo)
  people.step(step);
  expect(people.sim.poses.some((p) => p.id === 'mara')).toBe(false);
  const gate = placeSpot(npcDef('mara').work, 0);
  people.stage('story', [{ id: 'mara', x: gate.x, z: gate.z, yaw: gate.yaw, motion: 'idle' }]);
  expect(people.poses.find((p) => p.id === 'mara')).toMatchObject({ x: gate.x, z: gate.z, onStage: true, activity: 'work', motion: 'idle' });
  const anchor = people.anchors().find((a) => a.target.kind === 'talk' && a.target.npc === 'mara');
  expect(anchor).toMatchObject({ x: gate.x, z: gate.z });
  expect(people.use({ kind: 'talk', npc: 'mara' }, step)).toBe(true);
  expect(panel.isOpen).toBe(true);
  people.dispose();
});

test("the scene's layer wins over the story's and gives way when it is cleared; the figure plays the pose's motion", async () => {
  const { people } = await crowd();
  const rook = people.sim.poses.find((p) => p.id === 'rook')!;
  const a = placeSpot('campfire', 0), b = placeSpot('cookhouse', 0);
  people.stage('story', [{ id: 'rook', x: a.x, z: a.z, yaw: a.yaw, motion: 'idle' }]);
  people.stage('scene', [{ id: 'rook', x: b.x, z: b.z, yaw: b.yaw, motion: 'sit' }]);
  expect(people.poses.find((p) => p.id === 'rook')).toMatchObject({ x: b.x, z: b.z, motion: 'sit', place: rook.place });
  expect(people.poses.filter((p) => p.id === 'rook')).toHaveLength(1);
  people.draw(0, FRAME);
  expect(people.view.clipOf('rook')!.name).toBe('sit');
  people.stage('scene', null);
  expect(people.poses.find((p) => p.id === 'rook')).toMatchObject({ x: a.x, z: a.z, motion: 'idle' });
  people.stage('story', null);
  expect(people.poses).toBe(people.sim.poses); // nothing staged: the sim's own
  people.draw(0, FRAME);
  expect(people.view.clipOf('rook')!.name).not.toBe('sit'); // back to what the routine has him doing
  people.dispose();
});
