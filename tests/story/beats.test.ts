import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { FREE_RULES } from '../../src/story/beat';
import { makeOpeningBeats } from '../../src/story/beats/opening';
import { makeBeats, runBeats } from '../../src/story/beats';
import { GARDEN_SPOT, newDeep } from '../../src/story/deep';
import { SCENES } from '../../src/story/scenes';
import { SCENE_IDS } from '../../src/story/ids';
import { FRAGMENTS } from '../../src/story/fragments';
import { newStory } from '../../src/story/state';

// A beat reads its context only through the functions it is given, so these beats read none of it.
const ctx = {} as StoryCtx;
const beat = (id: string, parts: Partial<Beat> = {}): Beat => ({ id, step: () => undefined, ...parts });

test('runBeats merges rules: the slowest pace wins and any held night holds', () => {
  const none = runBeats([], ctx, []);
  expect(none.rules).toEqual(FREE_RULES);
  const merged = runBeats([
    beat('a', { rules: () => ({ pace: 0.5, holdNight: true }) }),
    beat('b', { rules: () => ({ pace: 0.8, sprint: false, gatesHeld: true }) }),
    beat('c'),
    beat('d', { rules: () => ({ noisy: true, sleep: false, exitLive: true }) }),
  ], ctx, []);
  expect(merged.rules).toEqual({ pace: 0.5, sprint: false, holdNight: true, gatesHeld: true, noisy: true, sleep: false, exitLive: true, armed: false, lantern: true });
  const alone = runBeats([beat('a', { rules: () => ({ sprint: true, sleep: true, holdNight: false }) })], ctx, []);
  expect(alone.rules).toEqual(FREE_RULES);
});

test("stage 6: any one beat arms the gun, and the gun's HUD is the first beat's that gives one", () => {
  expect(FREE_RULES.armed).toBe(false);
  const gun = { bullets: 20, targets: [{ kind: 'husk' as const, id: 3, x: 0, z: -10, size: 1 }] };
  const out = runBeats([
    beat('a', { rules: () => ({ armed: false }), hud: () => ({ gun: null }) }),
    beat('b', { rules: () => ({ armed: true }), hud: () => ({ gun }) }),
    beat('c', { hud: () => ({ gun: { bullets: 1, targets: [] } }) }),
  ], ctx, []);
  expect(out.rules.armed).toBe(true);
  expect(out.hud.gun).toBe(gun);
  expect('gun' in runBeats([beat('a')], ctx, []).hud).toBe(false);
});

test('the first stage call for an NPC wins', () => {
  const spot = { x: 1, z: 2, yaw: 0 };
  const out = runBeats([
    beat('a', { stage: () => [{ id: 'rook', role: { kind: 'hold', spot } }, { id: 'mara', role: { kind: 'follow', spacing: 1 } }] }),
    beat('b', { stage: () => [{ id: 'rook', role: { kind: 'hidden' } }, { id: 'ivo', role: { kind: 'hidden' } }] }),
  ], ctx, []);
  expect(out.stage.map((s) => [s.id, s.role.kind])).toEqual([['rook', 'hold'], ['mara', 'follow'], ['ivo', 'hidden']]);
});

test('the first non-null hud field wins, and cues, uses and props are gathered in order', () => {
  const inputs: StoryInput[] = [{ kind: 'dawn', cycle: 3 }];
  const seen: StoryInput[][] = [];
  const out = runBeats([
    beat('a', {
      hud: () => ({ objective: null, meter: { label: 'Fire', value: 0.5 } }),
      step: (_c, ins, cues: StoryCue[]) => { seen.push([...ins]); cues.push({ kind: 'toast', text: 'one' }); },
      uses: () => [{ use: 'cache', x: 1, z: 1, reach: 2, priority: 1, prompt: 'Open', verb: 'open' }],
    }),
    beat('b', {
      hud: () => ({ objective: 'Go', meter: { label: 'Other', value: 1 }, items: 'two traps' }),
      step: (_c, _ins, cues: StoryCue[]) => { cues.push({ kind: 'toast', text: 'two' }); },
      props: () => [{ id: 'cage', state: 'open', x: 0, z: 0, yaw: 0 }],
    }),
  ], ctx, inputs);
  expect(out.hud).toEqual({ objective: 'Go', meter: { label: 'Fire', value: 0.5 }, items: 'two traps' });
  expect(out.cues.map((c) => (c.kind === 'toast' ? c.text : ''))).toEqual(['one', 'two']);
  expect(out.uses).toHaveLength(1);
  expect(out.props).toHaveLength(1);
  expect(seen).toEqual([inputs]);
  expect(runBeats([], ctx, []).hud).toEqual({ objective: null, meter: null, items: null });
});

test('newStory is a blank story, and each call gives a fresh one', () => {
  expect(newStory()).toEqual({ name: null, gateBlocks: 0, rescue: null, trap: null, core: null, items: { traps: 0, swings: 0 }, final: null, pin: null, outRow: 0, tube: null, test: 0, idles: 0, opener: null, climb: { up: null, stacks: [], carry: null, gloves: false }, climbKept: { stackCap: false, nowallPass: -1, bench: null }, husks: { extra: [], catches: {} }, world: { sealed: [], doors: [], tool: false, raid: null }, tool: { v: 1, taken: false, shots: 20, deleted: [], locked: null }, grey: { seen: [], sat: false }, lift: { v: 1, chain: 'thin', thickCut: false, glassBroken: false, axes: [], background: null, door: false } });
  const a = newStory();
  a.items.traps = 2;
  expect(newStory().items.traps).toBe(0);
});

test('the registries are in place: makeBeats has unique ids and the scene and fragment tables are readable', () => {
  const ids = makeBeats().map((b) => b.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(typeof SCENES).toBe('object');
  expect(Array.isArray(FRAGMENTS)).toBe(true);
});

test('stage 3: no forecast beat; the map tube and the newcomers follow the rescue, in that order (the count and the twenty-first are retired, beta stage 01)', () => {
  const ids = makeBeats().map((b) => b.id);
  expect(ids).not.toContain('forecast');
  const at = ids.indexOf('rescue');
  expect(at).toBeGreaterThanOrEqual(0);
  expect(ids.slice(at + 1, at + 3)).toEqual(['maptube', 'newcomers']);
  for (const gone of ['count', 'twentyfirst']) expect(ids).not.toContain(gone);
});

test("stage 5: the memories and the old camp step before the truck, the deep's beats and the feats", () => {
  const ids = makeBeats().map((b) => b.id);
  const at = ids.indexOf('memories');
  expect(ids.slice(at, at + 4)).toEqual(['memories', 'oldcamp', 'truck', 'deep.home']);
});

test("stage 10: the lantern needs every beat's yes, and is free with none", () => {
  expect(FREE_RULES.lantern).toBe(true);
  expect(runBeats([], ctx, []).rules.lantern).toBe(true);
  expect(runBeats([beat('a', { rules: () => ({ lantern: true }) }), beat('b', { rules: () => ({ lantern: false }) })], ctx, []).rules.lantern).toBe(false);
  expect(runBeats([beat('a', { rules: () => ({ lantern: false }) }), beat('b', { rules: () => ({ lantern: true }) })], ctx, []).rules.lantern).toBe(false);
  expect(runBeats([beat('a', { rules: () => ({ lantern: true }) }), beat('b')], ctx, []).rules.lantern).toBe(true);
});

test("stage 10: the deep's kept beats, each once, right before the feats, which step last (beta stage 01: sap, giving it back and Rest are retired)", () => {
  const ids = makeBeats().map((b) => b.id);
  const deep = ['deep.home', 'deep.climb'];
  for (const id of [...deep, 'deep.burrow']) expect(ids.filter((x) => x === id), id).toHaveLength(1);
  expect(ids.slice(-3)).toEqual([...deep, 'feats']);
  // Beta stage 07: `_cut/` (the burrow's beat) steps right after the lift's, both ahead of the deadline, so Recycle Bin
  // at night 7's 21:00 wins over Release.
  expect(ids.slice(ids.indexOf('lift'), ids.indexOf('lift') + 3)).toEqual(['lift', 'deep.burrow', 'deadline']);
  for (const gone of ['gun.line', 'false.name', 'deep.sap', 'deep.giveback', 'deep.rest']) expect(ids, gone).not.toContain(gone);
});

test('stage 9: the truck steps right after the old camp, before the feats', () => {
  const ids = makeBeats().map((b) => b.id);
  expect(ids[ids.indexOf('oldcamp') + 1]).toBe('truck');
  expect(ids.indexOf('truck')).toBeLessThan(ids.indexOf('feats'));
});

test("stage 10: the deep's shared state starts empty, each call its own, and the garden lies off the grid to the east", () => {
  expect(newDeep()).toEqual({ sunk: null, withHollis: false, below: false, followHeld: false });
  const a = newDeep();
  a.withHollis = true;
  expect(newDeep().withHollis).toBe(false);
  expect(GARDEN_SPOT).toEqual({ x: 1000, z: 0, yaw: 0 });
});

test('the beats say which scenes a talk may follow (Beat.talksOnEnd, R33): Rook after Found, Ivo after rescueFound (the council is retired); every talk a beat opens on a scene\'s end is one of them', () => {
  // The old opening (Found, then Rook's talk) is out of makeBeats since beta stage 01, but its file is kept and still says it.
  const beats = [...makeOpeningBeats(), ...makeBeats()];
  const said = SCENE_IDS.filter((id) => beats.some((b) => b.talksOnEnd?.(id) === true));
  expect([...said].sort()).toEqual(['found', 'rescueFound']);
  // The talks the beats push as a scene ends: each `kind: 'talk'` cue, the scene's id on its line or the line before.
  const pushed: string[] = [];
  for (const file of readdirSync('src/story/beats')) {
    const lines = readFileSync(`src/story/beats/${file}`, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!line.includes("kind: 'talk'") || file === 'door.ts') return; // Rook at the door speaks as you come near
      const id = /id === '(\w+)'/.exec(`${lines[i - 1] ?? ''}\n${line}`);
      expect(id, `${file}:${i + 1}`).not.toBeNull();
      pushed.push(id![1]);
    });
  }
  expect([...pushed].sort()).toEqual(['found', 'rescueFound']);
});
