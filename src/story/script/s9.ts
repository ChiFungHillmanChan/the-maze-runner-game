// S9 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): people's beta-only lines, by id,
// exactly as the script has it (the existing routine lines stay in people/lines). Change a line there first. `{todo}`
// and `{zone}` are filled by code; `{p}` is the dev's pause markup, which a person's line drops (plainLine). Tove's
// copy line has four variants, kept under `tove.copy.<kind>`. `any.strike_ok` is everyone's answer but Rook's to "Don't
// move tonight." (added by cast); `any.strike_end` and `unnamed.leave` are your replies that end those talks (added by
// cast). Pure data.

import { S9_CLIMB } from './s9climb';

export const S9 = Object.freeze({
  ...S9_CLIMB, // the climb's eight (Kit's ladder, Mara's gloves, Bram's stack): lane 05's, said by beats/climb
  // The talk at the door, day 1 (story/beats/door), and your two answers.
  'rook.door1': 'The list says say hello.',
  'rook.door2': 'But Kit found a button in the maze, just past the north gate. It says not to press it.',
  'rook.door_people': 'Show me the people.',
  'rook.door_button': "Where's the button?",
  'rook.todo': "Board's up. Today it wants: {todo}.",
  'rook.todo_none': "Board's got a note on it, not a list. Never seen that.",
  'rook.trustlow': "You've been doing things that get people hurt. Stop.",
  'rook.chain': "Don't go down there. The last one who went down… I can't remember their name.",
  'rook.gotin': 'Something got in last night. The fences are down and the sheep are everywhere.',
  'rook.unnamed': "New one in the lift. No face. Don't stare.",
  'rook.strike': 'Nobody moves. Got it.',
  'mara.patch': "Sit. You're bleeding. Again.",
  'mara.lena': "Someone used to call me something else. I don't remember what.",
  'pell.map': "Map's updated. Still no exit. I've walked every corridor.",
  'pell.todo': "It's like it was never drawn.",
  'kit.bell': 'Bell!',
  'hollis.camp': "There's an old camp by the Duskmere wall. Older than us. There's a list of names there.",
  'lio.drive': "I'll teach you. Husks come to the noise, so don't stop.",
  'tamsin.tea': 'Iced lemon tea, less sweet.',
  'tamsin.glass': 'That case was for fires. Was there a fire?',
  'tamsin.fen': '…Fen?{p} Where did you hear that?',
  'sol.leaves': 'Out past the third ring the trees have no leaves. Like nobody finished them.',
  'dace.build': "Tonight it's {zone}. I can hear it already.",
  'dace.tape': 'Found it in the maze. Someone whispering. Take it, it scares me.',
  'dace.tape_ask': "What's on that tape?",
  // Your questions that S9's question lines answer (added by gaps-loop).
  'mara.lena_ask': "The box's password starts with your name?",
  'pell.todo_ask': "Where's the exit?",
  'hollis.camp_ask': 'Anything out there older than the base?',
  'lio.drive_ask': 'Can you teach me to drive?',
  'sol.leaves_ask': 'Know anything about the trees out there?',
  // Kit's chalk to the first name, that name home again, and a missing name told to Rook (blind play, round 7).
  'kit.arrows_ask': 'Are those your chalk arrows in the maze?',
  'kit.arrows': 'Mine. One of them goes back to the same place every night, like it dropped something there. So I marked the way. The chalk was just in my pocket one day.',
  'kit.back_ask': '{who} is back.',
  'kit.back': 'I know. The count was one over today. I looked twice. This time there was somebody there.',
  'rook.missing_ask': 'There was somebody called {who}.',
  'rook.missing': "{who}? I don't know that one. I should. …{who}. There, said aloud, once. We keep the place.",
  'tove.arrive': "Hi. I'm Tove. I think. Is that right?",
  'tove.copy.climb': 'I tried the wall. Like you.',
  'tove.copy.doors': 'I broke a door. Like you.',
  'tove.copy.sunset': 'I sat and watched it go down. Like you.',
  'tove.copy.talk': 'I talked to everyone. Like you.',
  'bram.wood': 'Wood…',
  'unnamed.any': '(unwritten)',
  'any.strike_opt': "Don't move tonight.",
  'any.strike_ok': "By the fire at nine. I won't move.",
  'any.strike_end': 'All right.',
  'unnamed.leave': '…',
} as const);

export type S9Id = keyof typeof S9;

/** A person's line as the dialogue shows it: the dev's pause marks (`{p}`, `{p2}`) dropped, a space kept between words. */
export function plainLine(text: string): string {
  return text.replace(/\{p2?\}/g, '').replace(/ {2,}/g, ' ').trim();
}
