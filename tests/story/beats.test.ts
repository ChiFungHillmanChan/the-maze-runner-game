import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { FREE_RULES } from '../../src/story/beat';
import { makeBeats, runBeats } from '../../src/story/beats';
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
  expect(merged.rules).toEqual({ pace: 0.5, sprint: false, holdNight: true, gatesHeld: true, noisy: true, sleep: false, exitLive: true });
  const alone = runBeats([beat('a', { rules: () => ({ sprint: true, sleep: true, holdNight: false }) })], ctx, []);
  expect(alone.rules).toEqual(FREE_RULES);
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
  expect(newStory()).toEqual({ name: null, gateBlocks: 0, rescue: null, trap: null, core: null, items: { traps: 0, swings: 0 }, final: null });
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

test('the beats say which scenes a talk may follow (Beat.talksOnEnd, R33): Rook after the arrival and the council, Ivo after rescueFound; every talk a beat opens on a scene\'s end is one of them', () => {
  const beats = makeBeats();
  const said = SCENE_IDS.filter((id) => beats.some((b) => b.talksOnEnd?.(id) === true));
  expect([...said].sort()).toEqual(['arrival', 'council', 'rescueFound']);
  // The talks the beats push as a scene ends: each `kind: 'talk'` cue, the scene's id on its line or the line before.
  const pushed: string[] = [];
  for (const file of readdirSync('src/story/beats')) {
    const lines = readFileSync(`src/story/beats/${file}`, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!line.includes("kind: 'talk'")) return;
      const id = /id === '(\w+)'/.exec(`${lines[i - 1] ?? ''}\n${line}`);
      expect(id, `${file}:${i + 1}`).not.toBeNull();
      pushed.push(id![1]);
    });
  }
  expect([...pushed].sort()).toEqual(['arrival', 'council', 'rescueFound']);
});
