import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { CutscenePlayer, type FxCue } from '../../src/game/cutscene';
import { EndingFxSystem, type EndingFxDeps } from '../../src/game/endingFx';
import { newPlayer } from '../../src/game/player';
import { placeSpot } from '../../src/people/places';
import type { PropView } from '../../src/story/beat';
import { LET_GO, endingAnchors } from '../../src/story/endingAnchors';
import type { SceneId } from '../../src/story/ids';
import { movieSite } from '../../src/story/movies';
import type { SceneSite } from '../../src/story/beat';
import { FlatWalls } from '../../src/render/flatWalls';
import type { MazeMeshes } from '../../src/render/maze';
import { EndingMovies } from '../../src/game/endingMovies';

// Beta stage 11: the endings' scenes in the game: the cutscene player hands their dev lines and effects on as they pass,
// the effects system keeps them and drives the screens, the sounds, the frozen frame, No Walls' walls and the bin's beds.

/** The real player playing `id`, the host's dev and fx hooks recorded. */
function player(id: SceneId, site: SceneSite) {
  const you = Object.assign(newPlayer(0), { x: 4, z: 7, yaw: 0 });
  const dev: [string, string][] = [], fx: (FxCue | null)[] = [];
  let skip = false;
  const cut = new CutscenePlayer({
    kit: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 100) },
    overlay: { show: () => {}, hide: () => {} }, fade: () => {}, people: { stage: () => {} },
    audio: { story: () => {}, hushStory: () => {}, filmFrom: () => {} },
    cage: Object.assign(new THREE.Object3D(), { storyPose: () => {} }), player: you,
    anchors: () => ({ player: { x: you.x, z: you.z, yaw: you.yaw }, npc: () => you, place: placeSpot, site: {} }),
    input: () => ({ skipHeld: skip }), gate: () => ({ talking: false, menuOpen: false, blackout: false, hidden: false, tabHidden: false }), name: () => 'Ash',
    dev: (i, text) => dev.push([i, text]), fx: (c) => fx.push(c),
  });
  cut.play({ id, site });
  cut.startNext();
  return { cut, dev, fx, skip: () => void (skip = true) };
}
const SITE = movieSite('crash', undefined, { player: { x: 4, z: 7, yaw: 0 }, lift: 0, exit: null, people: [] });

describe('the cutscene player hands them on', () => {
  test("a scene's dev lines and effects go to the host as they pass, once each; the end takes every effect down", () => {
    const p = player('end.crash', SITE);
    for (let i = 0; i < 400 && p.cut.filming(); i++) p.cut.advance(0.05);
    expect(p.dev).toEqual([['end.crash.0', 'Why did that happen? I need to check the log.']]);
    expect(p.fx.map((c) => (c ? `${c.t} ${c.fx} ${c.state}` : null))).toEqual(['0 freeze on', '0 stuck on', '2.6 stuck off', '2.6 crash on', null]);
  });

  test('a skip passes none of what is left, and still takes every effect down', () => {
    const p = player('end.white', SITE);
    p.cut.advance(0.2);
    p.skip(); // held SCENES.skipHold (0.5 s): it fires before the white's cue at 1 s
    for (let i = 0; i < 40 && p.cut.filming(); i++) p.cut.advance(0.05);
    expect(p.cut.filming()).toBe(false);
    expect(p.dev).toEqual([]);
    expect(p.fx).toEqual([null]);
  });

  test("White's other take plays its own scene, and its end is the ending's", () => {
    const play = vi.fn(), then = vi.fn();
    const movies = new EndingMovies(play, () => ({}));
    expect(movies.reach('white', then, { ...LET_GO })).toBe(true);
    expect(play).toHaveBeenCalledWith({ id: 'end.white.go', site: { take: 'go' } });
    movies.done('end.white');
    expect(then).not.toHaveBeenCalled();
    movies.done('end.white.go');
    expect(then).toHaveBeenCalledOnce();
  });
});

/** The system with stand-ins: what it shows, its sounds, the walls' level, the scene's time and the flat day settable. */
function rig() {
  const shown: unknown[] = [];
  const audio = { stuck: vi.fn(), tune: vi.fn() };
  const levels: number[] = [];
  const s = { t: null as number | null, flat: false };
  const d: EndingFxDeps = {
    view: { show: (x) => shown.push(x), hide: () => shown.push('hide'), dispose: () => shown.push('dispose') },
    audio, sceneTime: () => s.t, walls: { set: (l) => levels.push(l) }, flatDay: () => s.flat, player: { x: 0, z: 0 },
  };
  return { sys: new EndingFxSystem(d), shown, audio, levels, s };
}
const cue = (t: number, fx: FxCue['fx'], state: string, over?: number): FxCue => ({ t, kind: 'fx', fx, state, ...(over === undefined ? {} : { over }) });

describe('the effects system', () => {
  test('nothing up: no screen, no sound, the walls standing', () => {
    const r = rig();
    r.sys.draw();
    expect([r.shown, r.audio.stuck.mock.calls, r.levels]).toEqual([[], [], [1]]);
    expect([r.sys.frozen, r.sys.flat]).toEqual([false, false]);
  });

  test('Not Responding: the frame frozen, the buffer stuck, then the black screen; all down at the end', () => {
    const r = rig();
    r.s.t = 0;
    r.sys.cue(cue(0, 'freeze', 'on'));
    r.sys.cue(cue(0, 'stuck', 'on'));
    r.sys.draw();
    expect(r.sys.frozen).toBe(true);
    expect(r.audio.stuck.mock.calls).toEqual([[true]]);
    r.s.t = 2.6;
    r.sys.cue(cue(2.6, 'stuck', 'off'));
    r.sys.cue(cue(2.6, 'crash', 'on'));
    r.sys.draw();
    expect(r.audio.stuck.mock.calls).toEqual([[true], [false]]);
    expect(r.shown.at(-1)).toMatchObject({ crash: 'Level_01 is not responding.' });
    r.sys.cue(null);
    r.sys.draw();
    expect(r.sys.frozen).toBe(false);
    expect(r.shown.at(-1)).toBe('hide');
  });

  test("MAZE!!'s tune on with its credits, off with the scene", () => {
    const r = rig();
    r.s.t = 1.2;
    r.sys.cue(cue(1.2, 'tune', 'on'));
    r.sys.draw();
    r.sys.draw();
    r.sys.cue(null);
    r.sys.draw();
    expect(r.audio.tune.mock.calls).toEqual([[true], [false]]);
  });

  test("No Walls: down all the flat day, held down by the restore's cue after it, rising over the cue's time", () => {
    const r = rig();
    r.s.flat = true;
    r.sys.draw();
    expect([r.levels.at(-1), r.sys.flat]).toEqual([0, true]);
    r.s.flat = false; // the dusk: the ending reached, the flat day over
    r.s.t = 0;
    r.sys.cue(cue(0, 'walls', 'down'));
    r.sys.draw();
    expect([r.levels.at(-1), r.sys.flat]).toEqual([0, true]);
    r.sys.cue(cue(4, 'walls', 'rise', 6));
    r.s.t = 7;
    r.sys.draw();
    expect(r.levels.at(-1)).toBeCloseTo(0.5, 9);
    expect(r.sys.flat).toBe(false);
    r.sys.cue(null);
    r.sys.draw();
    expect(r.levels.at(-1)).toBe(1);
  });

  test("Recycle Bin: the bar counts the sleepers and you; the beds go one by one with the scene's time", () => {
    const r = rig();
    const beds: PropView[] = [1, 2, 3].flatMap((i) => [
      { id: 'bed', key: `NPC_0${i}`, state: 'made', x: i * 4, z: 0, yaw: 0 }, { id: 'sleeper', key: `NPC_0${i}`, state: 'asleep', x: i * 4, z: 0, yaw: 0 },
    ]);
    expect(r.sys.dress(beds)).toBe(beds); // nothing up: the props as they are
    r.s.t = 2;
    r.sys.cue(cue(2, 'bar', 'on', 12));
    r.sys.cue(cue(2, 'beds', 'on', 12));
    r.sys.draw();
    expect(r.shown.at(-1)).toMatchObject({ bar: { label: 'Emptying _cut/ (4 items)', value: 0 } });
    r.s.t = 14;
    expect(r.sys.dress(beds).filter((p) => p.id === 'bed').map((p) => p.state)).toEqual(['gone', 'gone', 'gone']);
    r.s.t = 3;
    expect(r.sys.dress(beds).filter((p) => p.id === 'bed').map((p) => p.state)).toEqual(['made', 'made', 'gone']); // the furthest first
  });

  test('disposed: the sounds stopped, the screens gone', () => {
    const r = rig();
    r.s.t = 0;
    r.sys.cue(cue(0, 'stuck', 'on'));
    r.sys.draw();
    r.sys.dispose();
    expect(r.audio.stuck.mock.calls).toEqual([[true], [false]]);
    expect(r.shown.at(-1)).toBe('dispose');
  });
});

describe("No Walls' walls (render/flatWalls)", () => {
  const mesh = (visible = true) => Object.assign(new THREE.Object3D(), { visible });
  const meshes = () => {
    const glyph = () => ({ group: mesh(), inner: mesh() });
    return {
      walls: { look: { light: { wallFoot: { value: 1 } } } },
      fixed: [mesh(), mesh()], shift: { meshes: [mesh()] }, grooves: [mesh()], ivy: [mesh(false)],
      gateLeaves: [mesh()], vaultDoors: [mesh()], coreDoor: mesh(), locks: { mesh: mesh() }, vaultGlyphs: [glyph()], coreGlyph: glyph(), near: mesh(),
    } as unknown as MazeMeshes;
  };

  test('down in the floor, rising, and standing again with what others hid still hidden', () => {
    const m = meshes(), w = new FlatWalls(m);
    const cached = m.fixed[0]!;
    cached.matrixAutoUpdate = false;
    w.set(0);
    expect(m.walls.look.light.wallFoot.value).toBe(0);
    cached.updateMatrixWorld();
    expect(cached.matrixWorld.elements[13]).toBeCloseTo(-33);
    expect(m.fixed.every((f) => !f.visible && f.position.y < -30)).toBe(true);
    expect([m.gateLeaves[0]!.visible, m.coreDoor.visible, m.locks.mesh.visible]).toEqual([false, false, false]);
    w.set(3.5 / 33);
    expect(m.walls.look.light.wallFoot.value).toBeCloseTo(0.5);
    w.set(0.5);
    expect(m.walls.look.light.wallFoot.value).toBe(1);
    cached.updateMatrixWorld();
    expect(cached.matrixWorld.elements[13]).toBeCloseTo(-16.5);
    expect(m.fixed[0]!.visible).toBe(true);
    expect(m.fixed[0]!.position.y).toBeCloseTo(-16.5, 9);
    expect(m.ivy[0]!.visible).toBe(false); // hidden before: stays hidden
    w.set(1);
    cached.updateMatrixWorld();
    expect(cached.matrixWorld.elements[13]).toBe(0);
    expect(m.fixed.every((f) => f.visible && f.position.y === 0)).toBe(true);
    expect([m.gateLeaves[0]!.visible, m.coreDoor.visible, m.ivy[0]!.visible]).toEqual([true, true, false]);
    expect(w.now).toBe(1);
    expect(m.walls.look.light.wallFoot.value).toBe(1);
  });
});

test('the run lays its anchors under a cue that names none, and a site the cue names wins', () => {
  const run = { player: { x: 1, z: 2, yaw: 0.5 }, lift: 0, exit: null, people: ['rook' as const] };
  expect(movieSite('bin', undefined, run).site).toEqual({ x: 1, z: 2, yaw: 0.5, y: 0 });
  expect(movieSite('stay', { site: { x: 9, z: 9, yaw: 0 } }, run).site).toEqual({ x: 9, z: 9, yaw: 0 });
  expect(endingAnchors(run).crowd).toEqual(['rook']);
});
