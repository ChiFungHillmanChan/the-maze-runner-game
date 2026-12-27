// The beta script's S10 (Husks), and S18's call.* and name.learned, from docs/superpowers/specs/2026-12-01-beta-build-script.md.
// The script is the source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). A
// line missing from it is added to the script first, marked `(added by husks)`. Pure data.

import type { HuskOwner } from '../../people/husks';

/** What one of the ten says (S10), by plate. */
export interface HuskScript {
  /**
   * The old line, repeated at night and said in sleep by day: one, or (NPC_10) a pool said in your voice, picked as
   * S1's pools are. NPC_08 whispers too quietly to read: WHISPER.
   */
  readonly old: readonly string[];
  /** The extra sleep talk (by day, in its bed: stage 07's bedside crouch). */
  readonly sleep: readonly string[];
  /** A crouch the sleep talk needs: Juno's after 10 s, Wren's in `_cut/` only. */
  readonly crouch?: 'ten' | 'cut';
  /** Called right (§17.8), said once, softly. */
  readonly reply: string;
}

/** NPC_08's whisper, and the sleep talk of anyone cut this run: too quiet to read. */
export const WHISPER = '(…)';
/** Called right, each Husk says once, softly (S10). */
export const CALLED_REPLY = '…Yes.';

/** NPC_10's lines: things you've never said, in your voice (S10). */
export const REMY_POOL: readonly string[] = [
  'I almost made it last time.',
  "You're wearing my shirt.",
  "Don't sleep in my bed.",
  'Turn left. No, the other left.',
  "They'll fix the wall. They always fix the wall.",
  'Is it still a TODO?',
];

/** S10 by owner, NPC_01 to NPC_10. */
export const S10: Readonly<Record<'ivo' | 'cass' | 'oren' | 'juno' | 'bram' | 'ewan' | 'fen' | 'wren' | 'arlo' | 'you', HuskScript>> = {
  ivo: { old: ["This map's wrong…"], sleep: ['Left at the fountain. No. The other fountain.'], reply: CALLED_REPLY },
  cass: { old: ['What number am I?'], sleep: ["I've been here since morning."], reply: CALLED_REPLY },
  oren: { old: ['The water still has no sound.'], sleep: ['Listen. Nothing.'], reply: CALLED_REPLY },
  juno: { old: ["Wait for me, I'm coming."], sleep: ["…it's me, Juno."], crouch: 'ten', reply: "I'm here." },
  bram: { old: ['Not enough wood.'], sleep: ['One more tree.'], reply: CALLED_REPLY },
  ewan: { old: ['The fence… has to be fixed before dawn.'], sleep: ['Hold the post. Hold it.'], reply: CALLED_REPLY },
  fen: { old: ['Iced lemon tea, less sweet.'], sleep: ['No ice. Less sweet.'], reply: CALLED_REPLY },
  wren: { old: [WHISPER], sleep: ["Wren. My name's Wren."], crouch: 'cut', reply: CALLED_REPLY },
  arlo: { old: ['I only got here on day 34.'], sleep: ['Am I late? Am I late.'], reply: CALLED_REPLY },
  you: { old: REMY_POOL, sleep: REMY_POOL, reply: 'Took you long enough.' },
};

/** The S10 lines of `owner`'s Husk: one of the ten's, or null for a person cut this run (their own line: huskLines). */
export function huskScript(owner: HuskOwner): HuskScript | null {
  return (S10 as Readonly<Record<string, HuskScript>>)[owner] ?? null;
}

/** S18 call.prompt. */
export const CALL_PROMPT = 'Hold Q to call a name';
/** S18 call.prompt.touch (added by husks): the same, on a touch screen's mouth button. */
export const CALL_PROMPT_TOUCH = 'Hold the mouth to call a name';
/** The same with a Husk in earshot, not a bed (added after the blind play of 2026-12-27: "Name? Call who, and why?"). */
export const CALL_PROMPT_HUSK = 'A Husk is near. Hold Q to call it by its name';
export const CALL_PROMPT_HUSK_TOUCH = 'A Husk is near. Hold the mouth to call it by its name';
/** S18 call.pick (added after the blind play of 2026-12-27, where a player pressed 1): under the open ring until a name is picked. */
export const CALL_PICK = 'Move the mouse to a name, then let go of Q';
/** S18 call.pick.touch: the same, on a touch screen. */
export const CALL_PICK_TOUCH = 'Slide to a name, then let go';
/** S18 call.none. */
export const CALL_NONE = "You don't know any names yet.";
/** What a called name did, in words: a wall can hide the plate that answers (added 2026-12-27). */
export const CALL_RIGHT = 'That is its name. It walks with you now.';
export const CALL_WRONG = 'That is not its name. It is running at you!';
/** S18 name.look (added by husks): the prompt at a place a name is learned, and its verb. */
export const NAME_LOOK = 'Look closer';
export const NAME_LOOK_VERB = 'Look';
/** S18 name.learned (added by husks): the toast when a name is learned. `{name}` is filled by code. */
export const NAME_LEARNED = 'A name, remembered: {name}';
