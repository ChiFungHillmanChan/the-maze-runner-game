import { describe, expect, test } from 'vitest';
import { SPAWN } from '../../src/core/baseLayout';
import { PHASE_LENGTH } from '../../src/core/clock';
import { canSleep } from '../../src/game/interact';
import { chapterSave } from '../../src/game/chapterStart';
import type { SaveData } from '../../src/core/save';
import type { StoryCue } from '../../src/story/beat';
import type { BeatsOut } from '../../src/story/beats';
import { MEMORY_PEOPLE, askFlag, heldFlag, memoryId, mission, remembers, type MemoryNpc } from '../../src/story/ids';
import { fragmentCell } from '../../src/story/memories';
import { GRAPH, openMissions } from '../../src/story/missions';
import { StoryRig } from './harness';

// The walk through every memory (stage 5, Task 6): from chapter 4's start, where everyone has come and every trust
// stands at 25 or more, each of the nineteen asks after a talk, their keepsake is picked up where it lies and given
// back to them. Every name comes once with the nineteenth; Hollis then remembers his old camp, and its bundle is
// ending 12; with 12 in the book, the camp completes by itself and no ending comes again (Review Focus 1, 2 and 3).

const SEED = 1;
/** Seconds a frame of the walk runs. */
const FRAME = 10;
/** One day of frames: the most the walk waits for someone to be there to talk to. */
const DAY_FRAMES = Math.ceil(Object.values(PHASE_LENGTH).reduce((a, b) => a + b, 0) / FRAME);
const EVERY_NAME = 'Hidden mission: Every name';

const toasts = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'toast' ? [c.text] : []));
const endings = (cues: readonly StoryCue[]): StoryCue[] => cues.filter((c) => c.kind === 'ending');

/** The rig, with every frame's cues kept and the open request and memory missions counted at each. */
class Walk {
  readonly cues: StoryCue[] = [];
  /** The most request or memory missions open at any frame of the walk. */
  mostOpen = 0;

  constructor(readonly r: StoryRig) {}

  get flags(): Readonly<Record<string, number>> {
    return this.r.people.story.flags;
  }

  /** Request or memory missions open now: the board shows at most REQUESTS_SHOWN. */
  requestsOpen(): number {
    return openMissions(this.flags, this.r.day, this.r.book).filter((id) => {
      const kind = GRAPH.def(id).kind;
      return kind === 'request' || kind === 'memory';
    }).length;
  }

  see(out: BeatsOut): BeatsOut {
    this.cues.push(...out.cues);
    this.mostOpen = Math.max(this.mostOpen, this.requestsOpen());
    return out;
  }

  step(dt = FRAME): BeatsOut {
    return this.see(this.r.step([], dt));
  }

  /** Back to the base's spawn. */
  home(): void {
    this.r.at(SPAWN.x, SPAWN.z);
  }

  /** Frames of FRAME s until `npc` can be talked to, for at most one day of frames. */
  waitFor(npc: MemoryNpc): void {
    for (let i = 0; i <= DAY_FRAMES; i++) {
      if (this.r.canTalk(npc)) return;
      this.step();
    }
    throw new Error(`${npc} was not there to talk to for a whole day (day ${this.r.day})`);
  }

  /** Stands 1 m from `npc` where they are staged now. */
  beside(npc: MemoryNpc): void {
    const pose = this.r.staged.find((p) => p.id === npc);
    if (!pose) throw new Error(`${npc} is not staged`);
    this.r.at(pose.x + 1, pose.z);
  }
}

describe('the walk through every memory', () => {
  test('each of the nineteen asks, is given their memory back, and Every name comes once; then the old camp is ending 12, and the book carries it', () => {
    const r = StoryRig.continueFrom(SEED, chapterSave(4, SEED));
    const w = new Walk(r);
    // Everyone has come by chapter 4, and every trust stands at 25 or more.
    for (const npc of MEMORY_PEOPLE) expect(r.people.trust[npc], npc).toBeGreaterThanOrEqual(25);

    for (const npc of MEMORY_PEOPLE) {
      w.home();
      w.waitFor(npc);
      r.talk(npc);
      w.step();
      expect(w.flags[askFlag(npc)], `${npc} asked`).toBeDefined();

      r.atCell(fragmentCell(r.world, npc));
      w.see(r.use('memoryTake'));
      expect(w.flags[heldFlag(npc)], `${npc}'s keepsake picked up`).toBeDefined();

      w.home();
      w.waitFor(npc);
      w.beside(npc);
      w.see(r.use('memoryGive'));
      expect(w.flags[mission(memoryId(npc))], `${npc} remembers`).toBeDefined();
    }

    expect(w.mostOpen).toBeLessThanOrEqual(3);
    for (const npc of MEMORY_PEOPLE) expect(remembers(w.flags, npc), npc).toBe(true);
    expect(w.flags[mission('everyname')]).toBeDefined();
    expect(toasts(w.cues).filter((t) => t === EVERY_NAME)).toHaveLength(1);

    // The old camp: the morning after Hollis remembers.
    const hollisDay = w.flags[mission('memhollis')]!;
    w.home();
    for (let i = 0; i <= DAY_FRAMES && !canSleep(r.tp); i++) w.step();
    w.see(r.sleep());
    for (let i = 0; i <= DAY_FRAMES && !openMissions(w.flags, r.day, r.book).includes('oldcamp'); i++) w.step();
    expect(r.day).toBe(hollisDay + 1);
    expect(openMissions(w.flags, r.day, r.book)).toContain('oldcamp');
    const snap: SaveData = r.snapshot();
    expect(snap.people.story.flags[mission('oldcamp')]).toBeUndefined();

    r.atCell(fragmentCell(r.world, 'oldcamp'));
    w.see(r.use('campTake'));
    expect(w.flags[heldFlag('oldcamp')]).toBeDefined();
    w.home();
    w.waitFor('hollis');
    w.beside('hollis');
    const given = w.see(r.use('campGive'));
    expect(endings(given.cues)).toEqual([{ kind: 'ending', n: 12 }]);
    expect(w.flags[mission('oldcamp')]).toBeDefined();
    expect(w.mostOpen).toBeLessThanOrEqual(3);

    // The book carries it: from the same dawn's save with 12 in the book, the camp completes by itself on the first step
    // of the morning it opens (the save stands at the dawn before), and no ending comes.
    const again = StoryRig.continueFrom(SEED, snap);
    again.book = { 12: { firstDay: r.day, times: 1 } };
    const seen: StoryCue[] = [];
    while (again.day < r.day) {
      expect(again.done('oldcamp')).toBe(false);
      seen.push(...again.step([], FRAME).cues);
    }
    expect(again.done('oldcamp')).toBe(true);
    for (let i = 0; i < DAY_FRAMES; i++) seen.push(...again.step([], FRAME).cues);
    expect(again.step([], 0).uses.filter((u) => u.use === 'campTake' || u.use === 'campGive')).toEqual([]);
    expect(endings(seen)).toEqual([]);
  });
});
