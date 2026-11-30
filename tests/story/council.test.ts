import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import { checkScript } from '../../src/people/talk';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeBeats } from '../../src/story/beats';
import { TOMORROW_TOAST, makeCouncilBeats } from '../../src/story/beats/council';
import { presentIds } from '../../src/story/ending';
import { F, TALK_SETS, mission } from '../../src/story/ids';
import { missionStatus } from '../../src/story/missions';
import { ACT34_SCENES } from '../../src/story/scenes/act34';
import { newStory, type StorySave } from '../../src/story/state';

// The council (stage 6, Decision 14): its scene, then Rook's talk, and tomorrow night as the only choice. And the stage's
// rule that nobody dies outside the exit: no file under src/story kills anyone.

const DAY = 41;
const world = createWorld(1);

const pose = (id: NpcId, i: number): NpcPose => {
  const s = placeSpot('campfire', i);
  return { id, x: s.x, z: s.z, yaw: s.yaw, gait: 'still', activity: 'idle', place: 'campfire', onStage: true };
};

interface Rig {
  ctx: StoryCtx;
  beats: Beat[];
  story: StorySave;
  step(...inputs: StoryInput[]): StoryCue[];
}

/** The player at the fire on day DAY, the council open (code, exit and box done), everyone there. */
function rig(): Rig {
  const people = newPeople();
  for (const id of ['code', 'exit', 'box'] as const) setFlag(people, mission(id), DAY - 1);
  const story = newStory();
  const ctx = {
    seed: 1, world, tp: { day: DAY, phase: 'day', t: 100 }, dt: 0.1, people, story, run: newRun(), talking: null, husks: [], book: {},
    poses: CAST.map((d, i) => pose(d.id, i)), seenBy: () => false,
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
  } as unknown as StoryCtx;
  const beats = makeCouncilBeats();
  return {
    ctx, beats, story,
    step(...inputs) {
      const cues: StoryCue[] = [];
      for (const b of beats) b.step(ctx, inputs, cues);
      return cues;
    },
  };
}

const scenes = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'scene').map((c) => (c as { id: string }).id);

let r: Rig;
beforeEach(() => { r = rig(); });

describe('the council', () => {
  test('Rook asking plays the scene once with everyone present, then opens his talk', () => {
    setFlag(r.ctx.people, F.council, DAY);
    const cues = r.step();
    const [cue] = cues.filter((c): c is Extract<StoryCue, { kind: 'scene' }> => c.kind === 'scene');
    expect(cue.id).toBe('council');
    expect(cue.site?.crowd).toEqual(presentIds(r.ctx));
    expect(cue.site?.campfire).toEqual(placeSpot('campfire', 0));
    expect(scenes(r.step())).toEqual([]);
    expect(r.step({ kind: 'sceneDone', id: 'council', skipped: true }).filter((c) => c.kind === 'talk')).toEqual([{ kind: 'talk', npc: 'rook' }]);
  });

  test('it waits for the talk that asked for it to close', () => {
    r.ctx.talking = 'rook';
    setFlag(r.ctx.people, F.council, DAY);
    expect(scenes(r.step())).toEqual([]);
    r.ctx.talking = null;
    expect(scenes(r.step())).toEqual(['council']);
  });

  test("'Tomorrow night.' on day 41 is the night of day 42, the council done that day, and no swings added", () => {
    setFlag(r.ctx.people, F.council, DAY);
    r.step();
    r.step({ kind: 'sceneDone', id: 'council', skipped: false });
    setFlag(r.ctx.people, F.tomorrow, DAY);
    const cues = r.step();
    expect(r.story.final).toEqual({ day: DAY + 1, live: false, column: [], taken: [] });
    expect(r.ctx.people.story.flags[mission('council')]).toBe(DAY);
    expect(r.story.items.swings).toBe(0);
    expect(cues).toContainEqual({ kind: 'toast', text: TOMORROW_TOAST });
    expect(missionStatus('final', r.ctx.people.story.flags, DAY)).toBe('open');
    // Chosen once: a second step changes nothing.
    expect(r.step()).toEqual([]);
    expect(r.story.final?.day).toBe(DAY + 1);
  });

  test("'Not yet.' leaves it, and an old save's 'Tonight.' is no choice", () => {
    setFlag(r.ctx.people, F.council, DAY);
    r.step();
    r.step({ kind: 'sceneDone', id: 'council', skipped: false });
    expect(r.story.final).toBeNull();
    setFlag(r.ctx.people, 'council.tonight', DAY);
    r.step();
    expect(r.story.final).toBeNull();
    expect(hasFlag(r.ctx.people, mission('council'))).toBe(false);
  });

  test('a stale tomorrow flag never puts the night in the past', () => {
    r.ctx.tp = { day: DAY + 5, phase: 'dusk', t: 5 };
    setFlag(r.ctx.people, F.tomorrow, DAY);
    r.step();
    expect(r.story.final).toEqual({ day: DAY + 6, live: false, column: [], taken: [] });
  });

  test("Rook's talk sets no council.tonight any more, and his script still checks", () => {
    expect(TALK_SETS.rook).not.toContain('council.tonight');
    expect(checkScript(SCRIPTS.rook)).toEqual([]);
    expect(JSON.stringify(SCRIPTS.rook)).not.toContain('council.tonight');
  });

  test('the council scene names the rule of twenty', () => {
    expect(ACT34_SCENES.council!.lines.map((l) => l.text)).toContain('Then somebody stays. That is the rule of twenty.');
  });

  test('the council beat is among the story\'s beats', () => {
    expect(makeBeats().map((b) => b.id)).toContain('council');
  });
});

/** Every .ts file under `dir`. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? sources(p) : /\.ts$/.test(name) ? [p] : [];
  });
}

test('nobody dies outside the exit: no file under src/story calls killNpc (Review Focus 2)', () => {
  const files = sources('src/story');
  expect(files.length).toBeGreaterThan(10);
  for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/\bkillNpc\b/);
});
