import { CONFIG } from '../../config';
import { huskOf } from '../../people/husks';
import type { Spot } from '../../people/places';
import { hasFlag, setFlag } from '../../people/state';
import type { Beat, HuskView, PropView, StageCall, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import {
  CALL_PAUSE, CALL_TEXT, CALL_USE, FIRST_CLUE, HUSK_HEAR, HUSK_WORDS, JACKET_AT, JACKET_REACH, JACKET_TEXT, JACKET_USE,
  PAUSE_LINE, cluesFound, foundToast,
} from '../falseName';
import { F } from '../ids';
import { completeMission, missionStatus } from '../missions';

// Who has the false name? (stage 7, spec 8 and 6.4): the three clues to Mara's real name, out only while the `falsename`
// card is open, so never before ending 9 is in the book and never once the card is done. Her Husk says the name at
// night; an old rescue jacket on her step has it in the collar; and, once you hold a clue, she stands still when you
// call her by it. The second clue found completes the card and tells the box's password. The clues are the flags
// `clue.husk`, `clue.jacket` and `clue.call`; the beat's own state is only Mara's pause, which no save holds.

const NONE: readonly never[] = Object.freeze([]);
const MARA_HUSK = huskOf('mara');

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const isOpen = (c: StoryCtx): boolean => missionStatus('falsename', c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';
/** Mara where she stands now, on stage. */
const maraPose = (c: StoryCtx): { x: number; z: number } | null => c.poses.find((p) => p.id === 'mara' && p.onStage) ?? null;
/** Mara's Husk, when it is near enough to be heard. */
const huskNear = (c: StoryCtx): HuskView | null =>
  c.husks.find((h) => h.id === MARA_HUSK && dist(h, c.player) <= HUSK_HEAR) ?? null;

/** After a clue's flag is set: the first says one more is needed; the second completes the card and tells the password. */
function found(c: StoryCtx, out: StoryCue[]): void {
  const n = cluesFound(c.people.story.flags);
  if (n === 1) out.push({ kind: 'toast', text: FIRST_CLUE });
  else if (n >= 2 && completeMission(c.people, 'falsename', c.tp.day, undefined, c.book ?? {})) {
    out.push({ kind: 'toast', text: foundToast(c.story.name) });
  }
}

/** Who has the false name: its one piece of state is Mara's pause after she is called Lena. */
export function falseNameBeat(): Beat {
  let call: { t: number; spot: Spot } | null = null;

  /** Where Mara can be called by her real name now: a clue held, the call not made, by day or dusk, in no talk. */
  function callAt(c: StoryCtx): { x: number; z: number } | null {
    const p = c.people;
    if (call || hasFlag(p, F.clueCall) || !(hasFlag(p, F.clueHusk) || hasFlag(p, F.clueJacket))) return null;
    if ((c.tp.phase !== 'day' && c.tp.phase !== 'dusk') || c.talking !== null) return null;
    return maraPose(c);
  }

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    if (!isOpen(c)) {
      call = null;
      return;
    }
    const day = c.tp.day;
    // Clue 3's end: she has stood still long enough, and asks.
    if (call) {
      call.t += c.dt;
      if (call.t >= CALL_PAUSE) {
        call = null;
        out.push({ kind: 'say', who: 'mara', text: PAUSE_LINE });
        setFlag(c.people, F.clueCall, day);
        found(c, out);
      }
    }
    for (const input of inputs) {
      if (input.kind !== 'use' || !isOpen(c)) continue;
      if (input.use === 'readJacket') {
        // Clue 2: the jacket on her step.
        if (hasFlag(c.people, F.clueJacket) || dist(c.player, JACKET_AT) > JACKET_REACH) continue;
        out.push({ kind: 'say', who: null, text: JACKET_TEXT });
        setFlag(c.people, F.clueJacket, day);
        found(c, out);
      } else if (input.use === 'callLena') {
        // Clue 3's start: she stops where she is, facing you.
        const mara = callAt(c);
        if (!mara || dist(c.player, mara) > CONFIG.PEOPLE.talkReach) continue;
        out.push({ kind: 'say', who: null, text: CALL_TEXT });
        const yaw = Math.atan2(c.player.x - mara.x, -(c.player.z - mara.z)) + 0;
        call = { t: 0, spot: { x: mara.x, z: mara.z, yaw } };
      }
    }
    // Clue 1: her Husk, close by at night, says the name. Once.
    if (isOpen(c) && !hasFlag(c.people, F.clueHusk) && c.tp.phase === 'night') {
      const husk = huskNear(c);
      if (husk) {
        out.push({ kind: 'say', who: null, text: HUSK_WORDS });
        out.push({ kind: 'sound', id: 'murmur', at: { x: husk.x, z: husk.z } });
        setFlag(c.people, F.clueHusk, day);
        found(c, out);
      }
    }
    if (!isOpen(c)) call = null;
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    if (!isOpen(c)) return NONE;
    const list: StoryUse[] = [];
    if (!hasFlag(c.people, F.clueJacket)) {
      list.push({ use: 'readJacket', x: JACKET_AT.x, z: JACKET_AT.z, reach: JACKET_REACH, priority: 2, ...JACKET_USE });
    }
    const mara = callAt(c);
    if (mara) list.push({ use: 'callLena', x: mara.x, z: mara.z, reach: CONFIG.PEOPLE.talkReach, priority: 1, ...CALL_USE });
    return list;
  }

  function props(c: StoryCtx): readonly PropView[] {
    if (!isOpen(c) || hasFlag(c.people, F.clueJacket)) return NONE;
    return [{ id: 'keepsake', key: 'lena', state: 'flat', x: JACKET_AT.x, z: JACKET_AT.z, yaw: 0 }];
  }

  function stage(c: StoryCtx): readonly StageCall[] {
    if (!call || !isOpen(c)) return NONE;
    return [{ id: 'mara', role: { kind: 'hold', spot: call.spot, motion: 'idle' } }];
  }

  return { id: 'false.name', step, uses, props, stage };
}
