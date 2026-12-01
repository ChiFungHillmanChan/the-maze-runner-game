import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import { buildLayout } from '../../src/core/layout';
import { edgeBox } from '../../src/core/wallBoxes';
import type { NpcId } from '../../src/people/cast';
import { placeSpot, type Spot } from '../../src/people/places';
import { TALK_LIMITS } from '../../src/people/talk';
import { SCENE_IDS } from '../../src/story/ids';
import {
  checkScene, cuesBetween, propYawFromScene, readFor, resolveAt, sceneEnd, sceneFrame, sceneMayStart, SceneQueue, SkipHold,
  type AnchorCtx, type Scene, type SceneProbe,
} from '../../src/story/scene';
import { sceneFor, SCENES } from '../../src/story/scenes';

// Scenes built here, in pure data. Positions come from the base's own places, so no metre below is a base metre.
const player: Spot = placeSpot('campfire', 0);
const anchors = (site: AnchorCtx['site'] = {}): AnchorCtx => ({
  player,
  npc: (id: NpcId) => placeSpot('cookhouse', id === 'rook' ? 0 : 1),
  place: (p, slot) => placeSpot(p, slot),
  site,
});
const A = anchors();
const eyeKey = (t: number) => ({ t, eye: { ref: 'player' as const }, look: { ref: 'player' as const, fwd: 4 } });

const scene = (over: Partial<Scene> = {}): Scene => ({
  id: 'found', length: 10, letterbox: false, cast: [], camera: [eyeKey(0)], marks: [], lines: [], cues: [], ...over,
});

const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const fixedWalls = Array.from(buildLayout(1).fixed).flatMap((w, e) => (w ? [edgeBox(e)] : []));
const probe = (a: AnchorCtx = A): SceneProbe => ({
  anchors: a,
  blocked: (x, z) => BASE_SOLIDS.some((b) => inside(b, x, z)) || fixedWalls.some((b) => inside(b, x, z)),
});

test('resolveAt measures along the reference facing: fwd ahead, right to its right, turn added to the yaw', () => {
  const p = resolveAt({ ref: 'player', fwd: 2, right: 3, turn: 0.5, up: 1 }, A);
  const ahead = { x: Math.sin(player.yaw), z: -Math.cos(player.yaw) };
  const right = { x: Math.cos(player.yaw), z: Math.sin(player.yaw) };
  expect(p.x).toBeCloseTo(player.x + ahead.x * 2 + right.x * 3);
  expect(p.z).toBeCloseTo(player.z + ahead.z * 2 + right.z * 3);
  expect(p.y).toBe(1);
  expect(p.yaw).toBeCloseTo(player.yaw + 0.5);
  expect(resolveAt({ ref: 'player' }, A).y).toBe(CONFIG.PLAYER.eye);
  const slot = placeSpot('cookhouse', 1);
  expect(resolveAt({ ref: { place: 'cookhouse', slot: 1 } }, A)).toMatchObject({ x: slot.x, z: slot.z, yaw: slot.yaw });
  expect(resolveAt({ ref: { npc: 'rook' } }, A)).toMatchObject({ x: placeSpot('cookhouse', 0).x });
  expect(() => resolveAt({ ref: 'cage' }, A)).toThrow(/cage/);
  expect(resolveAt({ ref: 'cage', fwd: 1 }, anchors({ cage: { x: 4, z: 5, yaw: 0 } }))).toMatchObject({ x: 4, z: 4 });
});

test('sceneFrame at t 0 is the first key, at length the last', () => {
  const s = scene({
    camera: [
      { t: 0, eye: { ref: 'player', right: -2 }, look: { ref: 'player' }, fov: 60 },
      { t: 4, eye: { ref: 'player', right: 2 }, look: { ref: 'player', fwd: 3 }, fov: 80 },
    ],
  });
  const first = sceneFrame(s, 0, A).cam, last = sceneFrame(s, s.length, A).cam;
  const e0 = resolveAt({ ref: 'player', right: -2 }, A), e1 = resolveAt({ ref: 'player', right: 2 }, A);
  expect([first.x, first.z, first.fov]).toEqual([e0.x, e0.z, 60]);
  expect([last.x, last.z, last.fov]).toEqual([e1.x, e1.z, 80]);
  expect(sceneFrame(s, -5, A).cam).toEqual(first);
  expect(sceneFrame(s, 99, A).cam).toEqual(last);
});

test('a cut key jumps; others ease (the midpoint eye lies between the keys)', () => {
  const k = (t: number, right: number, cut?: boolean) => ({ t, eye: { ref: 'player' as const, right }, look: { ref: 'player' as const }, cut });
  const eased = scene({ camera: [k(0, 0), k(4, 8)] });
  const x = (s: Scene, t: number) => { const c = sceneFrame(s, t, A).cam; return Math.hypot(c.x - player.x, c.z - player.z); };
  expect(x(eased, 2)).toBeCloseTo(4);
  expect(x(eased, 1)).toBeGreaterThan(0);
  expect(x(eased, 1)).toBeLessThan(4);
  expect(x(eased, 1) + x(eased, 3)).toBeCloseTo(8); // smoothstep is symmetric about the midpoint
  const cut = scene({ camera: [k(0, 0), k(4, 8, true)] });
  expect(x(cut, 3.99)).toBeCloseTo(0);
  expect(x(cut, 4)).toBeCloseTo(8);
});

test('an actor walks to its mark at its speed and stops facing its face target', () => {
  const from = { ref: 'player' as const, fwd: 2 }, to = { ref: 'player' as const, fwd: 2, right: 7 };
  const s = scene({
    cast: [{ who: 'rook', at: from }],
    marks: [{ who: 'rook', t: 1, to, speed: 2, face: { ref: 'player' } }],
  });
  const start = resolveAt(from, A), end = resolveAt(to, A), face = resolveAt({ ref: 'player' }, A);
  const rook = (t: number) => sceneFrame(s, t, A).actors.find((x) => x.who === 'rook')!;
  expect(rook(0)).toMatchObject({ x: start.x, z: start.z, motion: 'idle' });
  expect(rook(1)).toMatchObject({ x: start.x, z: start.z, motion: 'walk' });
  const mid = rook(2.5); // 1.5 s at 2 m/s is 3 of the 7 metres
  expect(Math.hypot(mid.x - start.x, mid.z - start.z)).toBeCloseTo(3);
  expect(mid.motion).toBe('walk');
  expect(mid.yaw).toBeCloseTo(Math.atan2(end.x - start.x, -(end.z - start.z)));
  const done = rook(4.5); // 3.5 s walks all 7 m
  expect(done).toMatchObject({ x: end.x, z: end.z, motion: 'idle' });
  expect(done.yaw).toBeCloseTo(Math.atan2(face.x - end.x, -(face.z - end.z)));
  // With no speed it walks at ACTOR_SPEED, 1.4 m/s.
  const slow = scene({ cast: [{ who: 'rook', at: from }], marks: [{ who: 'rook', t: 0, to }] });
  const m = sceneFrame(slow, 2, A).actors[0];
  expect(Math.hypot(m.x - start.x, m.z - start.z)).toBeCloseTo(2.8);
});

test('a mark with no destination sets the resting motion and turns at once', () => {
  const s = scene({
    length: 60,
    cast: [{ who: 'mara', at: { ref: 'player' }, motion: 'sit' }],
    marks: [{ who: 'mara', t: 5, face: { ref: 'player', fwd: 3 } }, { who: 'mara', t: 30, motion: 'talk' }],
  });
  const at = (t: number) => sceneFrame(s, t, A).actors[0];
  expect(at(4).motion).toBe('sit');
  expect(at(20).motion).toBe('sit');
  expect(at(31).motion).toBe('talk');
  expect(at(6).yaw).toBeCloseTo(player.yaw);
});

test('a walk ends in its then pose; with none the actor goes back to its cast pose', () => {
  const to = { ref: 'player' as const, right: 3 };
  const cast = [{ who: 'mara' as const, at: { ref: 'player' as const }, motion: 'sit' as const }];
  const walk = (then?: 'talk') => scene({ length: 20, cast, marks: [{ who: 'mara', t: 0, to, speed: 1, then }] });
  const at = (s: Scene, t: number) => sceneFrame(s, t, A).actors[0];
  expect(at(walk('talk'), 1).motion).toBe('walk'); // while walking, mark.motion ?? walk
  expect(at(walk('talk'), 3).motion).toBe('talk');
  expect(at(walk('talk'), 15).motion).toBe('talk');
  expect(at(walk(), 3).motion).toBe('sit'); // the cast pose applies only when `then` is absent
  // `then` becomes the resting motion for the marks after it.
  const next = scene({ length: 20, cast, marks: [{ who: 'mara', t: 0, to, speed: 1, then: 'talk' }, { who: 'mara', t: 6, face: { ref: 'player' } }] });
  expect(at(next, 8).motion).toBe('talk');
  // A cut-off walk takes no `then`.
  const cut = scene({ length: 20, cast, marks: [{ who: 'mara', t: 0, to, speed: 1, then: 'talk' }, { who: 'mara', t: 1, to: { ref: 'player' }, speed: 1 }] });
  expect(at(cut, 1.5).motion).toBe('walk');
  const back = at(cut, 4);
  expect(Math.hypot(back.x - player.x, back.z - player.z)).toBeCloseTo(0);
  expect(back.motion).toBe('sit');
});

test('checkScene flags a mark that comes before the actor\'s walk can arrive', () => {
  const cast = [{ who: 'rook' as const, at: { ref: { npc: 'rook' as const } } }];
  const far = { ref: 'player' as const, right: 14 }; // 14 m: 10 s at 1.4 m/s
  const here = resolveAt(cast[0].at, A), there = resolveAt(far, A);
  const metres = Math.hypot(there.x - here.x, there.z - here.z);
  const arrive = metres / 1.4;
  const marks = (t: number, speed?: number) => [{ who: 'rook' as const, t: 0, to: far, speed }, { who: 'rook' as const, t, motion: 'talk' as const }];
  const at = (t: number, speed?: number) => checkScene(scene({ length: 80, cast, marks: marks(t, speed) }), [probe(anchors({}))]).join('\n');
  expect(at(arrive - 1)).toMatch(/rook's mark at .* comes before its walk can arrive/);
  expect(at(arrive + 0.01)).toBe('');
  expect(at(arrive)).toBe('');
  expect(at(arrive / 2, 2.8)).toBe(''); // a faster walk arrives sooner
  expect(at(arrive / 2 - 1, 2.8)).toMatch(/comes before its walk/);
  // Walks one after the other each wait for the last, from where it ended.
  const chain = scene({ length: 80, cast, marks: [{ who: 'rook', t: 0, to: far }, { who: 'rook', t: arrive + 1, to: { ref: { npc: 'rook' } } }, { who: 'rook', t: arrive + 2, motion: 'talk' }] });
  expect(checkScene(chain, [probe()]).join('\n')).toMatch(/comes before its walk/);
  // A mark for someone else does not count.
  const other = scene({ length: 80, cast: [...cast, { who: 'kit', at: { ref: { npc: 'kit' } } }], marks: [{ who: 'rook', t: 0, to: far }, { who: 'kit', t: 1, motion: 'talk' }] });
  expect(checkScene(other, [probe()])).toEqual([]);
});

test('a crowd stands in rows from site.crowd and walks as one', () => {
  const crowd = ['bram', 'kit', 'fen', 'juno', 'sol'] as const;
  const site = { crowd };
  const s = scene({ crowd: { at: { ref: 'player', fwd: 6 }, rows: 2, gap: 1.5, motion: 'walk' } });
  const f = sceneFrame(s, 0, anchors(site));
  expect(f.actors.map((x) => x.who)).toEqual([...crowd]);
  const centre = resolveAt({ ref: 'player', fwd: 6 }, A);
  const ahead = (x: { x: number; z: number }) => (x.x - centre.x) * Math.sin(player.yaw) - (x.z - centre.z) * Math.cos(player.yaw);
  expect(f.actors.slice(0, 3).every((x) => Math.abs(ahead(x)) < 1e-9)).toBe(true); // the front row
  expect(f.actors.slice(3).every((x) => ahead(x) < -1.4)).toBe(true); // the second row behind it
  expect(f.actors.every((x) => x.motion === 'walk')).toBe(true);
  expect(sceneFrame(s, 0, A).actors).toEqual([]); // no site.crowd, no crowd

  const walking = scene({ crowd: { at: { ref: 'player', fwd: 6 }, to: { ref: 'player', fwd: 6, right: 4 }, t: 1, rows: 1, gap: 1, motion: 'walk' } });
  const c = (t: number) => sceneFrame(walking, t, anchors({ crowd: ['bram', 'kit'] })).actors;
  expect(c(0.5)).toEqual(c(1)); // not yet moving
  expect(c(1)[0].motion).toBe('idle');
  expect(c(2)[0].motion).toBe('walk');
  const after = c(1 + 4 / 1.4 + 0.1);
  expect(after[0].motion).toBe('idle');
  expect(after[0].x).toBeCloseTo(c(1)[0].x + 4 * Math.cos(player.yaw));
});

test('a line shows from its t for readFor and not after', () => {
  const short = 'Stay close.', long = 'x'.repeat(75);
  expect(readFor(short)).toBe(CONFIG.SCENES.readMin);
  expect(readFor(long)).toBeCloseTo(75 / CONFIG.SCENES.readRate);
  const s = scene({
    lines: [
      { t: 1, who: 'rook', text: short },
      { t: 5, who: 'you', text: long },
      { t: 12, who: { crowd: 1 }, text: short, for: 2 },
    ],
    length: 20,
  });
  const line = (t: number, a = A) => sceneFrame(s, t, a).line;
  expect(line(0.99)).toBeNull();
  expect(line(1)).toEqual({ who: 'rook', text: short });
  expect(line(1 + readFor(short) - 0.01)).not.toBeNull();
  expect(line(1 + readFor(short))).toBeNull();
  expect(line(5)?.who).toBe('you');
  expect(line(5 + readFor(long) - 0.01)).not.toBeNull();
  expect(line(5 + readFor(long))).toBeNull();
  expect(line(13, anchors({ crowd: ['bram', 'kit'] }))?.who).toBe('kit');
  expect(line(13.5)).toBeNull(); // nobody stands at crowd 1, so nobody says it: the line is dropped, never shown unspoken
  expect(line(14, anchors({ crowd: ['bram', 'kit'] }))).toBeNull(); // `for` overrides
});

test('someone in site.gone is in no frame of the scene: not among its cast, and their line is not said (A2)', () => {
  const s = scene({
    cast: [{ who: 'rook', at: { ref: 'player', fwd: 2 } }, { who: 'ivo', at: { ref: 'player', fwd: 2, right: 1 } }],
    marks: [{ who: 'ivo', t: 1, to: { ref: 'player', fwd: 4 } }],
    lines: [
      { t: 0, who: 'rook', text: 'Mine.', for: 1 },
      { t: 1, who: 'ivo', text: 'His.', for: 1 },
      { t: 2, who: 'you', text: 'Yours.', for: 1 },
    ],
  });
  const who = (a: AnchorCtx, t = 0) => sceneFrame(s, t, a).actors.map((x) => x.who);
  expect(who(A)).toEqual(['rook', 'ivo']);
  expect(who(anchors({ gone: [] }))).toEqual(['rook', 'ivo']);
  expect(sceneFrame(s, 1.5, A).line).toEqual({ who: 'ivo', text: 'His.' });
  const gone = anchors({ gone: ['ivo'] });
  for (const t of [0, 1.5, 10]) expect(who(gone, t)).toEqual(['rook']);
  expect(sceneFrame(s, 0.5, gone).line).toEqual({ who: 'rook', text: 'Mine.' });
  expect(sceneFrame(s, 1.5, gone).line).toBeNull();
  expect(sceneFrame(s, 2.5, gone).line).toEqual({ who: 'you', text: 'Yours.' });
});

test("a camera key that is a shot of someone gone is left out, so the camera stays with the keys before it and never turns to where they would be; the first key always stands (NF-9)", () => {
  const key = (t: number, fwd: number, of?: NpcId) => ({ t, eye: { ref: 'player' as const }, look: { ref: 'player' as const, fwd }, of });
  const s = scene({
    cast: [{ who: 'rook', at: { ref: 'player', fwd: 2 } }, { who: 'ivo', at: { ref: 'player', fwd: 2, right: 1 } }],
    camera: [key(0, 2), key(2, 4), key(4, 8, 'ivo'), key(8, 12, 'ivo')],
  });
  const cam = (t: number, a: AnchorCtx) => sceneFrame(s, t, a).cam;
  // With him there every key is used, as with no `of` at all.
  for (const a of [A, anchors({ gone: [] }), anchors({ gone: ['rook'] })]) {
    expect(cam(8, a)).toEqual(sceneFrame(scene({ camera: [key(0, 2), key(2, 4), key(4, 8), key(8, 12)] }), 8, A).cam);
    expect(cam(3, a)).not.toEqual(cam(2, a)); // easing on to his shot
  }
  // With him gone his two keys are none: the same shots up to the last key before them, which then holds to the end.
  const gone = anchors({ gone: ['ivo'] });
  for (const t of [0, 1, 2]) expect(cam(t, gone)).toEqual(cam(t, A));
  for (const t of [2.5, 4, 6, 8, 10]) expect(cam(t, gone)).toEqual(cam(2, A));
  // The first key is the scene's own, whoever it names: a camera is never left with no key.
  const first = scene({ camera: [key(0, 2, 'ivo'), key(2, 4, 'ivo')] });
  expect(sceneFrame(first, 5, gone).cam).toEqual(sceneFrame(first, 0, A).cam);
});

test('a crowd line is said only by someone standing there: with a crowd of 0, 1 or 2, the lines past it are dropped', () => {
  const s = scene({
    crowd: { at: { ref: 'player', fwd: 6 }, rows: 1, gap: 1, motion: 'idle' },
    lines: [
      { t: 0, who: { crowd: 0 }, text: 'First.', for: 1 },
      { t: 1, who: { crowd: 1 }, text: 'Second.', for: 1 },
      { t: 2, who: { crowd: 2 }, text: 'Third.', for: 1 },
      { t: 3, who: 'you', text: 'Mine.', for: 1 },
    ],
  });
  const people: NpcId[] = ['bram', 'kit', 'fen'];
  for (let n = 0; n <= 3; n++) {
    const a = anchors({ crowd: people.slice(0, n) });
    const shown = [0.5, 1.5, 2.5].map((t) => sceneFrame(s, t, a).line);
    shown.forEach((l, i) => expect(l, `crowd of ${n}, line ${i}`).toEqual(i < n ? { who: people[i], text: ['First.', 'Second.', 'Third.'][i] } : null));
    // The player's own line never depends on who is there.
    expect(sceneFrame(s, 3.5, a).line).toEqual({ who: 'you', text: 'Mine.' });
  }
});

test('fade, flash, lights, letterbox, card and props follow their cues', () => {
  const s = scene({
    letterbox: true,
    cues: [
      { t: 2, kind: 'fade', to: 1, over: 2 },
      { t: 6, kind: 'fade', to: 0, over: 0 },
      { t: 3, kind: 'flash', over: 1 },
      { t: 1, kind: 'lights', level: 0.2, over: 2 },
      { t: 4, kind: 'card', text: 'Day one', for: 2 },
      { t: 5, kind: 'prop', id: 'cage', state: 'open', at: { ref: 'player', fwd: 3 } },
      { t: 7, kind: 'prop', id: 'cage', state: 'shut', at: { ref: 'player', fwd: 3 } },
    ],
  });
  const f = (t: number) => sceneFrame(s, t, A);
  expect(f(0).fade).toBe(0);
  expect(f(3).fade).toBeCloseTo(0.5);
  expect(f(4.5).fade).toBe(1);
  expect(f(6).fade).toBe(0);
  expect(f(3).flash).toBe(1);
  expect(f(3.25).flash).toBeCloseTo(0.75);
  expect(f(4).flash).toBe(0);
  expect(f(0).lights).toBe(1);
  expect(f(2).lights).toBeCloseTo(0.6);
  expect(f(9).lights).toBeCloseTo(0.2);
  expect(f(0).letterbox).toBe(0);
  expect(f(CONFIG.SCENES.barsIn / 2).letterbox).toBeCloseTo(CONFIG.SCENES.letterbox / 2);
  expect(f(1).letterbox).toBe(CONFIG.SCENES.letterbox);
  expect(sceneFrame(scene(), 1, A).letterbox).toBe(0);
  const bars = CONFIG.SCENES.barsIn, share = CONFIG.SCENES.letterbox;
  expect(f(bars / 4).letterbox).toBeCloseTo(share * 0.15625); // smoothstep(0.25), not a straight line
  expect(f(s.length).letterbox).toBe(0); // the bars ease out over the last barsIn
  expect(f(s.length - bars / 2).letterbox).toBeCloseTo(share / 2);
  expect(f(s.length - bars / 4).letterbox).toBeCloseTo(share * 0.15625);
  expect(f(s.length - bars).letterbox).toBe(share);
  expect(f(3.9).card).toBeNull();
  expect(f(4).card).toBe('Day one');
  expect(f(6).card).toBeNull();
  const ahead = resolveAt({ ref: 'player', fwd: 3 }, A);
  expect(f(4.9).props).toEqual([]);
  expect(f(5).props).toEqual([{ id: 'cage', state: 'open', x: ahead.x, z: ahead.z, yaw: propYawFromScene(player.yaw) }]);
  expect(f(8).props.map((p) => p.state)).toEqual(['shut']);
  // A prop with no place goes where the site's anchor of its name is.
  const caged = scene({ cues: [{ t: 0, kind: 'prop', id: 'cage', state: 'open' }] });
  expect(sceneFrame(caged, 1, anchors({ cage: { x: 8, z: 9, yaw: 1 } })).props[0]).toMatchObject({ x: 8, z: 9, yaw: -1 });
});

test('a prop cue\'s yaw is the prop frame\'s: an anchor yaw `a` and a turn `t` give PropView.yaw = -(a + t), and a yaw of 0 stays 0', () => {
  // A scene `At` faces the people's way (forward is (sin yaw, -cos yaw)); PropView.yaw is three's rotation.y, the negative.
  for (const [yaw, turn] of [[0, 0], [0.7, 0], [1.2, 0.5], [-2, 1], [Math.PI, Math.PI / 2]] as const) {
    const A2 = anchors({ cage: { x: 3, z: -4, yaw } });
    const s = scene({ cues: [{ t: 0, kind: 'prop', id: 'slab', state: 'shut', at: { ref: 'cage', turn } }] });
    const [p] = sceneFrame(s, 1, A2).props;
    expect(p.yaw, `${yaw} + ${turn}`).toBeCloseTo(-(yaw + turn), 12);
    expect(propYawFromScene(yaw + turn)).toBe(p.yaw);
  }
  const flat = scene({ cues: [{ t: 0, kind: 'prop', id: 'stone', state: 'fallen', at: { ref: 'cage' } }] });
  expect(Object.is(sceneFrame(flat, 1, anchors({ cage: { x: 1, z: 1, yaw: 0 } })).props[0].yaw, 0)).toBe(true);
  // A prop's +z is its front (render/storyProps): turned by rotation.y = a prop faces (sin, cos) of it, the mirror in z of the people's forward.
  const at = resolveAt({ ref: 'cage', turn: 0.9 }, anchors({ cage: { x: 0, z: 0, yaw: 0.4 } }));
  const [p] = sceneFrame(scene({ cues: [{ t: 0, kind: 'prop', id: 'slab', state: 'shut', at: { ref: 'cage', turn: 0.9 } }] }), 1, anchors({ cage: { x: 0, z: 0, yaw: 0.4 } })).props;
  expect([Math.sin(p.yaw), Math.cos(p.yaw)]).toEqual([expect.closeTo(-Math.sin(at.yaw), 12), expect.closeTo(Math.cos(at.yaw), 12)]);
});

test('a prop cue with no place never throws: the frame leaves it out, and checkScene flags it', () => {
  for (const id of ['shaft', 'stone', 'slab', 'timber', 'core'] as const) {
    const s = scene({ cues: [{ t: 0, kind: 'prop', id, state: 'up' }] });
    expect(sceneFrame(s, 1, anchors({ cage: { x: 1, z: 1, yaw: 0 } })).props, id).toEqual([]);
    expect(checkScene(s, [probe()]).join('\n'), id).toMatch(new RegExp(`prop cue for ${id} at 0 s has no .at.`));
    const placed = scene({ cues: [{ t: 0, kind: 'prop', id, state: 'up', at: { ref: 'player', fwd: 2 } }] });
    expect(checkScene(placed, [probe()]), id).toEqual([]);
    expect(sceneFrame(placed, 1, A).props).toHaveLength(1);
  }
  // A prop with an anchor of its own needs the site to place it: until then the frame omits it, the check says so.
  const cage = scene({ cues: [{ t: 0, kind: 'prop', id: 'cage', state: 'open' }] });
  expect(sceneFrame(cage, 1, A).props).toEqual([]);
  expect(checkScene(cage, [probe()]).join('\n')).toMatch(/anchor is not placed/);
  expect(checkScene(cage, [probe(anchors({ cage: { x: 3, z: 3, yaw: 0 } }))])).toEqual([]);
});

test('cuesBetween fires each one-shot cue once across any split of frames', () => {
  const cues: Scene['cues'] = [
    { t: 0, kind: 'sound', id: 'hatch' },
    { t: 1.5, kind: 'flash', over: 0.3 },
    { t: 3, kind: 'sound', id: 'bell' },
    { t: 3, kind: 'lights', level: 0.5, over: 1 },
    { t: 10, kind: 'fade', to: 1, over: 1 },
  ];
  const s = scene({ cues });
  const fire = (steps: number[]) => {
    const out: Scene['cues'] = [];
    let prev = -1;
    for (const t of steps) { out.push(...cuesBetween(s, prev, t)); prev = t; }
    return out;
  };
  const all = fire([10]);
  expect(all).toHaveLength(cues.length);
  for (const split of [[0, 3, 10], [1, 1.5, 2, 2.9, 3, 9, 10], Array.from({ length: 101 }, (_, i) => i / 10), [0.5, 10]]) {
    expect(fire(split)).toEqual(all);
  }
  expect(cuesBetween(s, 3, 10).map((c) => c.t)).toEqual([10]); // (t0, t1]: t0 is not in it
  expect(cuesBetween(s, 0, 3).map((c) => c.t)).toEqual([1.5, 3, 3]);
});

test('checkScene passes a sound scene', () => {
  expect(checkScene(scene(), [probe()])).toEqual([]);
});

test('checkScene flags a camera that does not end on the player\'s eye', () => {
  const off = scene({ camera: [eyeKey(0), { t: 5, eye: { ref: 'player', right: 1 }, look: { ref: 'player', fwd: 4 } }] });
  expect(checkScene(off, [probe()]).join('\n')).toMatch(/last camera key/);
  const high = scene({ camera: [eyeKey(0), { t: 5, eye: { ref: 'player', up: 3 }, look: { ref: 'player' } }] });
  expect(checkScene(high, [probe()]).join('\n')).toMatch(/last camera key/);
  const near = scene({ camera: [eyeKey(0), { t: 5, eye: { ref: 'player', right: CONFIG.SCENES.endEye / 2 }, look: { ref: 'player' } }] });
  expect(checkScene(near, [probe()])).toEqual([]);
  // The end spot is endAt when the scene has one.
  const moved = scene({ endAt: { ref: 'player', fwd: 3 }, camera: [eyeKey(0), { t: 5, eye: { ref: 'player', fwd: 3 }, look: { ref: 'player', fwd: 6 } }] });
  expect(checkScene(moved, [probe()])).toEqual([]);
  const want = resolveAt({ ref: 'player', fwd: 3 }, A);
  expect(sceneEnd(moved, A)).toEqual({ x: want.x, z: want.z, yaw: want.yaw });
  expect(sceneEnd(scene(), A)).toEqual(player);
  // A scene that ends at fade 1 need not return the camera.
  const black = scene({ ...off, cues: [{ t: 6, kind: 'fade', to: 1, over: 2 }] });
  expect(checkScene(black, [probe()])).toEqual([]);
  const notBlack = scene({ ...off, cues: [{ t: 6, kind: 'fade', to: 0.5, over: 2 }] });
  expect(checkScene(notBlack, [probe()]).join('\n')).toMatch(/last camera key/);
});

test('checkScene flags: too long, a 201-character line, overlapping lines, an unknown speaker, an actor ending inside a BASE_SOLID', () => {
  const msgs = (s: Scene, ps: readonly SceneProbe[] = [probe()]) => checkScene(s, ps).join('\n');
  expect(msgs(scene({ length: CONFIG.SCENES.sceneMax + 1 }))).toMatch(/limit/);
  expect(msgs(scene({ length: CONFIG.SCENES.sceneMax }))).toBe('');
  // Found has no limit of its own now (the trailer's went with it): the scenes' one.
  expect(msgs(scene({ id: 'found', length: CONFIG.SCENES.trailerMax + 0.5 }))).toBe('');
  expect(msgs(scene({ id: 'gate3', length: CONFIG.SCENES.gateMax + 0.5 }))).toMatch(/limit/);
  expect(msgs(scene({ id: 'gate3', length: CONFIG.SCENES.gateMax }))).toBe('');

  const withLine = (text: string, who: 'you' = 'you') => scene({ lines: [{ t: 0, who, text, for: 3 }] });
  expect(msgs(withLine('x'.repeat(TALK_LIMITS.line + 1)))).toMatch(/over 200 characters/);
  expect(msgs(withLine('x'.repeat(TALK_LIMITS.line)))).toBe('');
  expect(TALK_LIMITS.line + 1).toBe(201);

  const overlap = scene({ lines: [{ t: 0, who: 'you', text: 'one', for: 3 }, { t: 2, who: 'you', text: 'two', for: 1 }] });
  expect(msgs(overlap)).toMatch(/overlap/);
  const touching = scene({ lines: [{ t: 0, who: 'you', text: 'one', for: 3 }, { t: 3, who: 'you', text: 'two', for: 1 }] });
  expect(msgs(touching)).toBe('');
  const outOfOrder = scene({ lines: [{ t: 5, who: 'you', text: 'late', for: 1 }, { t: 5.5, who: 'you', text: 'early', for: 1 }, { t: 0, who: 'you', text: 'first', for: 1 }] });
  expect(msgs(outOfOrder)).toMatch(/overlap/);
  expect(msgs(scene({ length: 4, lines: [{ t: 3, who: 'you', text: 'too late', for: 2 }] }))).toMatch(/past the end/);
  expect(msgs(scene({ length: 4, lines: [{ t: 3, who: 'you', text: 'too late' }] }))).toMatch(/past the end/); // readMin is 1.5 s

  expect(msgs(scene({ lines: [{ t: 0, who: 'rook', text: 'Hello.', for: 2 }] }))).toMatch(/rook speaks but is not in the cast/);
  expect(msgs(scene({ lines: [{ t: 0, who: 'rook', text: 'Hello.', for: 2 }] }), [probe(anchors({ crowd: ['rook'] }))])).toBe('');
  const crowdLine = scene({ crowd: { at: { ref: 'player', fwd: 6 }, rows: 1, gap: 1, motion: 'idle' }, lines: [{ t: 0, who: { crowd: 2 }, text: 'Hello.', for: 2 }] });
  expect(msgs(crowdLine, [probe(anchors({ crowd: ['bram', 'kit', 'fen'] }))])).toBe('');
  expect(msgs(crowdLine, [probe(anchors({ crowd: ['bram', 'kit'] }))])).toMatch(/crowd member 2/);

  const twice = scene({ cast: [{ who: 'rook', at: { ref: { npc: 'rook' } } }, { who: 'rook', at: { ref: { npc: 'kit' } } }] });
  expect(msgs(twice)).toMatch(/rook is in the cast twice/);
  expect(msgs(scene({ marks: [{ who: 'kit', t: 0, motion: 'talk' }] }))).toMatch(/kit, who is not in the cast/);

  expect(msgs(scene({ camera: [eyeKey(1)] }))).toMatch(/first camera key/);
  expect(msgs(scene({ camera: [eyeKey(0), eyeKey(5), eyeKey(3)] }))).toMatch(/time order/);
  expect(msgs(scene({ camera: [] }))).toMatch(/no camera keys/);
});

test('checkScene flags an actor that starts or ends inside a BASE_SOLID, and a crowd that does', () => {
  const solid = BASE_SOLIDS[0];
  const centre = { x: (solid.minX + solid.maxX) / 2, z: (solid.minZ + solid.maxZ) / 2 };
  // A site anchor placed in the solid, so no literal metre is needed.
  const blockedAt = anchors({ cage: { ...centre, yaw: 0 }, trap: { ...centre, yaw: 0 } });
  const start = scene({ cast: [{ who: 'rook', at: { ref: 'cage' } }] });
  expect(checkScene(start, [probe(blockedAt)]).join('\n')).toMatch(/rook starts inside a wall or a solid/);
  const mark = scene({ cast: [{ who: 'rook', at: { ref: { npc: 'rook' } } }], marks: [{ who: 'rook', t: 1, to: { ref: 'trap' } }] });
  expect(checkScene(mark, [probe(blockedAt)]).join('\n')).toMatch(/rook's mark at 1 s is inside/);
  expect(checkScene(mark, [probe(anchors({ trap: { x: player.x, z: player.z, yaw: 0 } }))])).toEqual([]);
  const crowd = scene({ crowd: { at: { ref: 'cage' }, rows: 1, gap: 1, motion: 'idle' } });
  expect(checkScene(crowd, [probe(anchors({ cage: { ...centre, yaw: 0 }, crowd: ['bram'] }))]).join('\n')).toMatch(/crowd member bram starts inside/);
  // One bad probe among good ones is still reported, and an unplaced anchor is a finding rather than a throw.
  expect(checkScene(start, [probe(anchors({ cage: { x: player.x, z: player.z, yaw: 0 } })), probe(blockedAt)]).join('\n')).toMatch(/probe 1/);
  expect(checkScene(start, [probe()]).join('\n')).toMatch(/anchor "cage" is not placed/);
  // The fixed walls of a world count as solid too.
  const wall = Array.from(buildLayout(1).fixed).findIndex((w) => w);
  const box = edgeBox(wall);
  const inWall = anchors({ cage: { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2, yaw: 0 } });
  expect(checkScene(start, [probe(inWall)]).join('\n')).toMatch(/rook starts inside/);
});

// --- Third person -------------------------------------------------------------------------------------------------

test('with no third track a frame has no "you" and no third camera: third person films it as written (R29)', () => {
  const k0 = { t: 0, eye: { ref: 'player' as const, up: 0.6 }, look: { ref: 'player' as const, fwd: 4 } };
  const k1 = { t: 2, eye: { ref: 'player' as const, right: 3 }, look: { ref: 'player' as const, right: 3, fwd: 4, up: 3 } };
  const s = scene({ camera: [k0, k1] });
  for (const t of [0, 0.01, 0.5, 1, 1.5, 2, 5]) {
    const f = sceneFrame(s, t, A);
    expect([f.you, f.third], `t ${t}`).toEqual([null, null]);
  }
});

test('a third track places "you" from its keys (feet at up, 0 when left out) and films from its own camera keys', () => {
  const camera: Scene['camera'] = [
    { t: 0, eye: { ref: 'player', fwd: -3, up: 2.5 }, look: { ref: 'player', up: 1.5 } },
    { t: 4, eye: { ref: 'player', fwd: -1, right: 2, up: 3 }, look: { ref: 'player', fwd: 3 }, fov: 50 },
  ];
  const s = scene({
    third: {
      you: [
        { t: 0, at: { ref: 'player', up: 0.4 } },
        { t: 2, at: { ref: 'player', fwd: 3, turn: 4 } }, // 4 rad on: the short way is 2π − 4 back
        { t: 4, at: { ref: 'player', fwd: 3, right: 5 }, cut: true },
      ],
      camera,
    },
  });
  const you = (t: number) => sceneFrame(s, t, A).you!; // a third track's frame has one
  const at0 = resolveAt({ ref: 'player' }, A), at2 = resolveAt({ ref: 'player', fwd: 3 }, A), at4 = resolveAt({ ref: 'player', fwd: 3, right: 5 }, A);
  expect(you(0)).toEqual({ x: at0.x, y: 0.4, z: at0.z, yaw: player.yaw });
  expect(you(2)).toMatchObject({ x: at2.x, y: 0, z: at2.z, yaw: player.yaw + 4 });
  // Eased as the camera is: halfway at the middle (smoothstep 0.5), the yaw turned the short way.
  const mid = you(1);
  expect(mid.x).toBeCloseTo((at0.x + at2.x) / 2, 9);
  expect(mid.z).toBeCloseTo((at0.z + at2.z) / 2, 9);
  expect(mid.y).toBeCloseTo(0.2, 9);
  expect(mid.yaw).toBeCloseTo(player.yaw - (2 * Math.PI - 4) / 2, 9);
  // A cut key jumps at its t, with no walk up to it.
  expect(you(3.99)).toMatchObject({ x: expect.closeTo(at2.x, 9), z: expect.closeTo(at2.z, 9) });
  expect(you(4)).toMatchObject({ x: at4.x, y: 0, z: at4.z });
  // Its own camera, eased as the first-person one is; the first-person camera is still the scene's own.
  const filmed = scene({ camera });
  for (const t of [0, 1, 2.5, 4, 10]) {
    expect(sceneFrame(s, t, A).third, `t ${t}`).toEqual(sceneFrame(filmed, t, A).cam);
    expect(sceneFrame(s, t, A).cam, `t ${t}`).toEqual(sceneFrame(scene(), t, A).cam);
  }
});

test('checkScene: a third track\'s keys start at 0, in time order, none after the end, and the last "you" key is within endEye of the hand-back spot unless the scene ends black', () => {
  const you = (t: number, at: Scene['endAt'] = { ref: 'player' }) => ({ t, at: at! });
  const good: NonNullable<Scene['third']> = { you: [you(0), you(5)], camera: [eyeKey(0), eyeKey(5)] };
  const msgs = (third: Partial<NonNullable<Scene['third']>>, over: Partial<Scene> = {}) => checkScene(scene({ third: { ...good, ...third }, ...over }), [probe()]).join('\n');
  expect(msgs({})).toBe('');
  expect(msgs({ you: [] })).toMatch(/the third track has no "you" keys/);
  expect(msgs({ camera: [] })).toMatch(/the third track has no camera keys/);
  expect(msgs({ you: [you(1), you(5)] })).toMatch(/the third track's first "you" key is at 1, not 0/);
  expect(msgs({ camera: [eyeKey(0.5), eyeKey(5)] })).toMatch(/the third track's first camera key is at 0.5, not 0/);
  expect(msgs({ you: [you(0), you(6), you(5)] })).toMatch(/the third track's "you" keys are not in time order/);
  expect(msgs({ camera: [eyeKey(0), eyeKey(6), eyeKey(5)] })).toMatch(/the third track's camera keys are not in time order/);
  expect(msgs({ you: [you(0), you(11)] })).toMatch(/a third track "you" key falls after the scene ends/);
  expect(msgs({ camera: [eyeKey(0), eyeKey(10.5)] })).toMatch(/a third track camera key falls after the scene ends/);
  expect(msgs({ you: [you(0), you(10)], camera: [eyeKey(0), eyeKey(10)] })).toBe(''); // at the end is not after it
  // The last "you" key hands back where the player is put: on the ground at the end spot.
  expect(msgs({ you: [you(0), you(5, { ref: 'player', right: 0.1 })] })).toMatch(/the third track's last "you" key is 0.10 m from the hand-back spot, over 0.05 \(probe 0\)/);
  expect(msgs({ you: [you(0), you(5, { ref: 'player', right: CONFIG.SCENES.endEye / 2 })] })).toBe('');
  expect(msgs({ you: [you(0), you(5, { ref: 'player', up: 0.5 })] })).toMatch(/last "you" key is 0.50 m/); // feet off the ground
  const moved = { endAt: { ref: 'player' as const, fwd: 3 }, camera: [eyeKey(0), { t: 5, eye: { ref: 'player' as const, fwd: 3 }, look: { ref: 'player' as const, fwd: 6 } }] };
  expect(msgs({ you: [you(0), you(5, { ref: 'player', fwd: 3 })] }, moved)).toBe('');
  expect(msgs({}, moved)).toMatch(/last "you" key is 3.00 m/);
  // A scene that ends black need not hand back where it shows you.
  expect(msgs({ you: [you(0), you(5, { ref: 'player', right: 4 })] }, { cues: [{ t: 6, kind: 'fade', to: 1, over: 2 }] })).toBe('');
  // A third key on an anchor the beat did not place is a finding, as any other key's is.
  expect(msgs({ you: [you(0), you(2, { ref: 'trap' }), you(5)] })).toMatch(/the anchor "trap" is not placed \(probe 0\)/);
  expect(msgs({ camera: [eyeKey(0), { t: 2, eye: { ref: 'cage' }, look: { ref: 'player' } }] })).toMatch(/the anchor "cage" is not placed/);
  expect(msgs({ camera: [eyeKey(0), { t: 2, eye: { ref: 'player' }, look: { ref: 'socket' } }] })).toMatch(/the anchor "socket" is not placed/);
  // A scene with no third track is checked as before.
  expect(checkScene(scene(), [probe()])).toEqual([]);
});

test('SkipHold fires once after 0.5 s held and not again until released', () => {
  const hold = new SkipHold();
  expect(CONFIG.SCENES.skipHold).toBe(0.5);
  expect(hold.update(true, 0.25)).toBe(false);
  expect(hold.progress).toBeCloseTo(0.5);
  expect(hold.update(true, 0.24)).toBe(false);
  expect(hold.update(true, 0.02)).toBe(true);
  expect(hold.progress).toBe(1);
  for (let i = 0; i < 20; i++) expect(hold.update(true, 0.1)).toBe(false);
  expect(hold.update(false, 0.1)).toBe(false);
  expect(hold.progress).toBe(0);
  expect(hold.update(true, 0.6)).toBe(true);
  // Let go early and the ring empties.
  expect(hold.update(false, 0.1)).toBe(false);
  hold.update(true, 0.4);
  hold.update(false, 0.1);
  expect(hold.progress).toBe(0);
  expect(hold.update(true, 0.4)).toBe(false);
});

test('SkipHold.reset empties the ring, and a press still held through it must be let go first', () => {
  const hold = new SkipHold();
  expect(hold.update(true, 0.6)).toBe(true);
  hold.reset(); // the next scene starts with the key still down
  expect(hold.progress).toBe(0);
  for (let i = 0; i < 20; i++) expect(hold.update(true, 0.1)).toBe(false);
  hold.update(false, 0.1);
  expect(hold.update(true, 0.5)).toBe(true);
  // A fresh hold is not latched by a reset with nothing held.
  hold.update(false, 0.1);
  hold.reset();
  expect(hold.update(true, 0.5)).toBe(true);
});

test("SceneQueue: one pushed `first` goes ahead of those waiting (stage 10, an ending's movie), and a duplicate of it is still dropped", () => {
  const q = new SceneQueue();
  q.push({ id: 'gate1' });
  q.push({ id: 'gate2' });
  q.push({ id: 'end13', site: { crowd: ['rook'] } }, true);
  q.push({ id: 'end13' }, true); // waiting already: dropped, and the first one's site stands
  q.push({ id: 'gate3' });
  expect(q.size).toBe(4);
  expect(q.next(false)).toBeNull(); // it still waits its turn behind one that is playing
  expect(q.next(true)).toEqual({ id: 'end13', site: { crowd: ['rook'] } });
  expect([q.next(true), q.next(true), q.next(true), q.next(true)]).toEqual([{ id: 'gate1' }, { id: 'gate2' }, { id: 'gate3' }, null]);
  q.push({ id: 'gate1' }, true); // into an empty queue: the same as any push
  expect(q.next(true)).toEqual({ id: 'gate1' });
});

test('SceneQueue never plays two at once and drops a duplicate', () => {
  const q = new SceneQueue();
  q.push({ id: 'gate1' });
  q.push({ id: 'gate2', site: { crowd: ['rook'] } });
  q.push({ id: 'gate1', site: { crowd: ['kit'] } });
  expect(q.size).toBe(2);
  expect(q.next(false)).toBeNull(); // one is playing: none is handed out
  expect(q.size).toBe(2);
  expect(q.next(true)).toEqual({ id: 'gate1' });
  expect(q.next(true)).toEqual({ id: 'gate2', site: { crowd: ['rook'] } });
  expect(q.next(true)).toBeNull();
  expect(q.size).toBe(0);
  q.push({ id: 'gate1' }); // once it has played it can be queued again
  expect(q.size).toBe(1);
});

test('sceneMayStart waits for talk, menu, blackout, hiding and a hidden tab', () => {
  const free = { talking: false, menuOpen: false, blackout: false, hidden: false, tabHidden: false };
  expect(sceneMayStart(free)).toBe(true);
  for (const key of Object.keys(free) as (keyof typeof free)[]) expect(sceneMayStart({ ...free, [key]: true }), key).toBe(false);
});

test('every SceneId has a written scene, and sceneFor refuses an id with none', () => {
  for (const id of SCENE_IDS) {
    const s = SCENES[id];
    expect(s, id).toBeDefined();
    expect(s!.id).toBe(id);
    expect(sceneFor(id), id).toBe(s);
  }
  // (Each scene's own file checks it with checkScene against its own anchors.)
  expect(Object.keys(SCENES).sort()).toEqual([...SCENE_IDS].sort());
  expect(() => sceneFor('nowhere' as never)).toThrow(/nowhere/);
});

test('scene.ts never imports the scenes, and the table is whole whichever act file loads first', async () => {
  // The act files import `readFor` and the types from scene.ts, so a cycle through scenes/index would leave SCENES empty.
  expect(readFileSync('src/story/scene.ts', 'utf8')).not.toMatch(/from\s+['"]\.\/scenes/);
  const files = ['opening', 'act1', 'act2', 'act34', 'npc', 'gun'];
  for (const first of files) {
    vi.resetModules();
    const act = (await import(`../../src/story/scenes/${first}.ts`)) as Record<string, object>;
    const index = await import('../../src/story/scenes');
    const format = await import('../../src/story/scene');
    const owned = Object.values(act).flatMap((table) => Object.keys(table));
    expect(owned.every((id) => id in index.SCENES), first).toBe(true);
    for (const id of Object.keys(index.SCENES)) expect(index.sceneFor(id as never), `${first}: ${id}`).toBe(index.SCENES[id as keyof typeof index.SCENES]);
    expect(index.sceneFor('found').id).toBe('found');
    expect(format.checkScene(index.sceneFor('found'), [probe()]), first).toEqual([]);
  }
});
