import { CONFIG } from '../../config';
import { WHISPERERS } from '../../people/routine';
import { hasFlag, setFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { FRAGMENTS } from '../fragments';
import { F, heard } from '../ids';
import { completeMission } from '../missions';

// Act 3's whisperers beat (C16, C17): overhearing the meeting, the pages the whisperers hold, and the code those pages
// make. The listening seconds live in the beat, not in the save: they are kept through one meeting and no longer.

const { range, seconds, fragments, needed } = CONFIG.OVERHEAR;

const CAUGHT_TOAST = "You caught a few words. It's in your journal.";
const PAGE_TOAST = "A page, handed over at last. It's in your journal.";

/** The flags that give a held page: asking (`page.*`) or confronting (`confront.*`). Dace holds page 1, Wren page 2. */
const HELD_PAGES: readonly { page: number; flags: readonly string[] }[] = [
  { page: 1, flags: [F.pageDace, F.confrontDace] },
  { page: 2, flags: [F.pageWren, F.confrontWren] },
];

/** The fragments a journal lists under Overheard, in the order they were numbered; a number with no text is left out. */
export function overheard(flags: Record<string, number>): string[] {
  const out: string[] = [];
  for (let n = 1; n <= fragments; n++) {
    const text = FRAGMENTS[n - 1];
    if (Object.hasOwn(flags, heard(n)) && text !== undefined) out.push(text);
  }
  return out;
}

/** The number of the next fragment to hear, or null when all are heard. */
function nextFragment(flags: Record<string, number>): number | null {
  for (let n = 1; n <= fragments; n++) if (!Object.hasOwn(flags, heard(n))) return n;
  return null;
}

const heardCount = (flags: Record<string, number>): number => {
  let k = 0;
  for (let n = 1; n <= fragments; n++) if (Object.hasOwn(flags, heard(n))) k++;
  return k;
};

/** Whether a fragment was already caught on `day`. */
const heardOn = (flags: Record<string, number>, day: number): boolean => {
  for (let n = 1; n <= fragments; n++) if (flags[heard(n)] === day) return true;
  return false;
};

/** Where the whisperers meet now: the middle of those standing at it, or null when there is no meeting. */
function meetingSpot(c: StoryCtx): { x: number; z: number } | null {
  const at = c.poses.filter((p) => WHISPERERS.includes(p.id) && p.activity === 'meet' && p.gait === 'still');
  if (at.length === 0) return null;
  return { x: at.reduce((s, p) => s + p.x, 0) / at.length, z: at.reduce((s, p) => s + p.z, 0) / at.length };
}

/** Whether the player is close enough to the meeting to hear it. */
function inEarshot(c: StoryCtx): boolean {
  const spot = meetingSpot(c);
  return spot !== null && Math.hypot(c.player.x - spot.x, c.player.z - spot.z) <= range;
}

/** Whether the player is in a state to catch words: crouched, not in a hide spot, and unseen by all three. */
const listening = (c: StoryCtx): boolean =>
  c.player.crouched && !c.player.hidden && WHISPERERS.every((id) => !c.seenBy(id));

export function makeWhisperBeats(): Beat[] {
  /** Seconds listened so far at this meeting, and the day they were heard. */
  let listened = 0;
  let listenedOn = 0;
  /** Pages already handed over by this beat, so a slow frame never gives one twice. */
  const given = new Set<number>();

  /** Whether overhearing can go on today: Kit has tipped the player off, a fragment is left, and none was caught today. */
  const open = (c: StoryCtx): boolean => {
    const flags = c.people.story.flags;
    return hasFlag(c.people, F.tip) && nextFragment(flags) !== null && !heardOn(flags, c.tp.day);
  };

  const overhearing: Beat = {
    id: 'whisper.overhear',
    step(c, _inputs, out: StoryCue[]) {
      const flags = c.people.story.flags;
      if (listenedOn !== c.tp.day) { listened = 0; listenedOn = c.tp.day; }
      if (meetingSpot(c) === null) listened = 0;
      else if (open(c) && inEarshot(c) && listening(c)) {
        listened += c.dt;
        const next = nextFragment(flags);
        if (listened >= seconds && next !== null) {
          setFlag(c.people, heard(next), c.tp.day);
          listened = 0;
          out.push({ kind: 'toast', text: CAUGHT_TOAST });
        }
      }
      if (heardCount(flags) >= needed) {
        // Its outcome (stage 6): `confront` once either page was confronted out of whoever held it, else `trust`.
        const confronted = hasFlag(c.people, F.confrontDace) || hasFlag(c.people, F.confrontWren);
        completeMission(c.people, 'whisper', c.tp.day, confronted ? 'confront' : 'trust');
      }
    },
    hud(c) {
      if (!open(c) || !inEarshot(c)) return {};
      return { meter: { label: 'Listening', value: Math.min(1, listened / seconds) } };
    },
  };

  const pages: Beat = {
    id: 'whisper.pages',
    step(c, _inputs, out: StoryCue[]) {
      for (const { page, flags } of HELD_PAGES) {
        if (given.has(page) || c.run.pages[page - 1]) continue;
        if (!flags.some((f) => hasFlag(c.people, f))) continue;
        given.add(page);
        out.push({ kind: 'page', page }, { kind: 'toast', text: PAGE_TOAST });
      }
    },
  };

  const code: Beat = {
    id: 'whisper.code',
    step(c) {
      if (c.run.pages.length >= CONFIG.PAGES && c.run.pages.every(Boolean)) completeMission(c.people, 'code', c.tp.day);
    },
  };

  return [overhearing, pages, code];
}
