import { CONFIG } from '../config';
import type { SaveData } from '../core/save';
import { CAST } from '../people/cast';
import { becomeRunner, grantForecast } from '../people/runner';
import { setFlag } from '../people/state';
import { chapterDef } from '../story/chapters';
import { F, heard, mission, outcomeFlag, type ChapterNo } from '../story/ids';
import { actFor, MISSIONS } from '../story/missions';
import { suggestName } from '../story/names';
import { startSave } from './runFlow';

// A New Game started at a later chapter (spec 10.1 and 15; Decision 16): the save a run in that chapter starts from, at
// the dawn of the chapter's guide day, as if every earlier chapter had been played through with Ivo brought home.

/** How much each person's trust stands above their start, for each chapter already behind the player. */
const TRUST_PER_CHAPTER = 10;
/** The beats' flags of chapter 1 (the rules, Mara's offer, the name) and chapter 2 (the rescue, Ivo home, the specials it gives). */
const CHAPTER_1_FLAGS: readonly string[] = [F.rules, F.test, F.named];
const CHAPTER_2_FLAGS: readonly string[] = [F.found, F.help, F.helped, F.home, 'special.mara', 'special.ivo'];
/** Chapter 3's: Kit's tip, the fragments overheard, both whisperers' pages, and Ewan's fire built. */
const CHAPTER_3_FLAGS: readonly string[] = [
  F.tip, ...Array.from({ length: CONFIG.OVERHEAR.needed }, (_, i) => heard(i + 1)), F.pageDace, F.pageWren, F.fire, F.built,
];

/**
 * The save a run in chapter `ch` starts from, on `seed`. Chapter 1 is a New Game's (startSave). A later one is a New
 * Game's stores and fields, with, on the day before the chapter's start day: every earlier chapter's main missions done
 * (the rescue as `home`), set as flags (a mission's pacing would refuse a `morning` one on its need's day), and the flags
 * their beats would have set; the runner test passed at its limit (the rescue's forecast from chapter 3); all the pages
 * and the core door open in chapter 4; a suggested name; trust 10 a chapter over each person's start; and the act the
 * graph reads. No feat is ever set (Review Focus 4).
 */
export function chapterSave(ch: ChapterNo, seed: number): SaveData {
  const save = startSave(seed);
  if (ch === 1) return save;
  const { startDay } = chapterDef(ch);
  const day = startDay - 1;
  const { people, runner } = save;
  const mark = (flag: string): void => setFlag(people, flag, day);

  for (const m of MISSIONS) if (m.kind === 'main' && m.chapter < ch) mark(mission(m.id));
  if (ch >= 3) mark(outcomeFlag('rescue', 'home'));
  const flags = [...CHAPTER_1_FLAGS, ...(ch >= 3 ? CHAPTER_2_FLAGS : []), ...(ch >= 4 ? CHAPTER_3_FLAGS : [])];
  for (const flag of flags) mark(flag);
  for (const d of CAST) if (d.arrivesOn === undefined || d.arrivesOn <= day) mark(`met.${d.id}`);

  const raise = TRUST_PER_CHAPTER * (ch - 1);
  for (const d of CAST) people.trust[d.id] = Math.min(CONFIG.TRUST.max, d.trustStart + raise);

  becomeRunner(runner, day, CONFIG.RUNNER_TEST.limit);
  if (ch >= 3) grantForecast(runner, 'rescue');
  if (ch >= 4) {
    save.pages = save.pages.map(() => true);
    save.coreDoorOpen = true;
  }
  save.story!.name = suggestName(seed);
  people.story.act = actFor(people.story.flags, startDay, true);
  save.cycle = day;
  return save;
}
