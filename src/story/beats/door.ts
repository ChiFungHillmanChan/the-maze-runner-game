import { SHELTER, toWorld } from '../../core/baseLayout';
import type { NpcId } from '../../people/cast';
import { hasFlag, type PeopleState } from '../../people/state';
import type { TalkView } from '../../people/talk';
import type { TimePoint } from '../../core/clock';
import type { Beat, StoryCtx } from '../beat';
import type { HeardView } from '../heard';
import { NOTHING_HEARD } from '../heard';
import { S2, type S2Id } from '../script/s2';
import { S9 } from '../script/s9';

// Day 1's first talk (design docs/superpowers/specs/2026-12-26-continuing-story-design.md, Design 3): Rook waits a few
// steps from your door, says two lines and asks which you want first, the people or the button. He speaks first, once,
// when you come near and the dev has nothing to say; Use opens it sooner. The dev answers the choice, and the first
// steps card leads there (game/guideCoach). Once a game. After it, or later than day 1's daytime, Rook is met by his own
// script as ever (people/lines/rook): the talk here tells you nothing of the place. The talk's words and picks are the cast's (game/cast).

/** What you asked Rook for. */
export type DoorChoice = 'people' | 'button';
/** Flag: the choice, set on the day it was made. */
export const DOOR_FLAG: Readonly<Record<DoorChoice, string>> = Object.freeze({ people: 'day1.people', button: 'day1.button' });
const CHOICES: readonly DoorChoice[] = ['people', 'button'];
/** The dev's answer to it. */
const ANSWER: Readonly<Record<DoorChoice, S2Id>> = { people: 'open.people', button: 'open.button' };

/** The talk's node, and its picks' indexes (story/castLines has -1 to -4). */
export const DOOR_NODE = 'cast.door';
const DOOR_INDEX: Readonly<Record<DoorChoice, number>> = { people: -5, button: -6 };

/** Where Rook waits: out from your room's open front and a step to its side, looking in at you. */
export const DOOR_SPOT = Object.freeze({ ...toWorld(SHELTER, 1, SHELTER.d / 2 + 4.5), yaw: Math.PI });
/** How near (m) you come before he speaks. */
export const DOOR_REACH = 2.8;

/** Whether Rook's first talk is the one at the door. */
export function doorDue(tp: TimePoint, people: PeopleState, heard: HeardView = NOTHING_HEARD): boolean {
  return tp.day === 1 && tp.phase === 'day' && !hasFlag(people, 'met.rook') && doorChoice(people, 1) === null && !heard.has(S9['rook.door2']);
}

/** The talk: his two lines, your two answers. */
export function doorTalk(): TalkView {
  return {
    npc: 'rook', node: DOOR_NODE, lines: [S9['rook.door1'], S9['rook.door2']],
    replies: [{ text: S9['rook.door_people'], index: DOOR_INDEX.people }, { text: S9['rook.door_button'], index: DOOR_INDEX.button }],
  };
}

/** What reply `shown` of the talk at the door asks for; null for any other talk's. */
export function doorPick(view: TalkView, shown: number): DoorChoice | null {
  return view.node === DOOR_NODE ? CHOICES.find((c) => DOOR_INDEX[c] === view.replies[shown]?.index) ?? null : null;
}

/** What was chosen today, or null. */
export const doorChoice = (people: PeopleState, day: number): DoorChoice | null =>
  CHOICES.find((c) => people.story.flags[DOOR_FLAG[c]] === day) ?? null;

export function doorBeat(): Beat {
  const rook: NpcId = 'rook';
  let spoke = false;
  /** The choice as the last step saw it; undefined before the first (a save's own was answered then). */
  let seen: DoorChoice | null | undefined;
  let owed: DoorChoice | null = null;
  const due = (c: StoryCtx): boolean => doorDue(c.tp, c.people, c.heard);
  return {
    id: 'door',
    step(c, _inputs, out) {
      const chosen = doorChoice(c.people, c.tp.day);
      if (seen === null && chosen !== null) owed = chosen;
      seen = chosen;
      if (owed !== null && c.mayTalk !== false) {
        out.push({ kind: 'say', who: 'dev', id: ANSWER[owed], text: S2[ANSWER[owed]] });
        owed = null;
      }
      if (spoke || c.talking !== null || c.mayTalk === false || !due(c)) return;
      const at = c.poses.find((p) => p.id === rook && p.onStage);
      if (!at || Math.hypot(at.x - DOOR_SPOT.x, at.z - DOOR_SPOT.z) > 0.5 || Math.hypot(at.x - c.player.x, at.z - c.player.z) > DOOR_REACH) return;
      spoke = true;
      out.push({ kind: 'talk', npc: rook });
    },
    stage: (c) => (due(c) ? [{ id: rook, role: { kind: 'hold', spot: DOOR_SPOT, motion: 'idle' } }] : []),
  };
}
