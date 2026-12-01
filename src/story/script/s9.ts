// S9 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): people's beta-only lines, by id,
// exactly as the script has it (the existing routine lines stay in people/lines). Change a line there first. `{todo}`
// and `{zone}` are filled by code; `{p}` is the dev's pause markup, which a person's line drops (plainLine). Tove's
// copy line has four variants, kept under `tove.copy.<kind>`. `any.strike_ok` is everyone's answer but Rook's to "Don't
// move tonight." (added by cast); `any.strike_end` and `unnamed.leave` are your replies that end those talks (added by
// cast). Pure data.

export const S9 = Object.freeze({
  'rook.todo': "Board's up. Today it wants: {todo}.",
  'rook.todo_none': "Board's got a note on it, not a list. Never seen that.",
  'rook.trustlow': "You've been doing things that get people hurt. Stop.",
  'rook.chain': "Don't go down there. The last one who went down… I can't remember their name.",
  'rook.gotin': 'Something got in last night. The fences are down and the sheep are everywhere.',
  'rook.unnamed': "New one in the lift. No face. Don't stare.",
  'rook.strike': 'Nobody moves. Got it.',
  'mara.patch': "Sit. You're bleeding. Again.",
  'mara.gloves_ask': 'Gloves? Bring me two cloth.',
  'mara.gloves_give': "Here. Don't touch the spikes anyway.",
  'mara.lena': "Someone used to call me something else. I don't remember what.",
  'pell.map': "Map's updated. Still no exit. I've walked every corridor.",
  'pell.todo': "It's like it was never drawn.",
  'kit.chalk1': "Hey. Try my route. Eleven marks. Don't look down.",
  'kit.chalk2': 'They raised it. I added two marks.',
  'kit.spikes': "Spikes now. You'll want gloves. Mara can sew.",
  'kit.air': "There's something up top you can't see. Like glass. Try at night.",
  'kit.smooth': 'Finished walls have no gaps. Try the white ones out past the edge.',
  'kit.bell': 'Bell!',
  'hollis.camp': "There's an old camp by the Duskmere wall. Older than us. There's a list of names there.",
  'lio.drive': "I'll teach you. Husks come to the noise, so don't stop.",
  'tamsin.tea': 'Iced lemon tea, less sweet.',
  'tamsin.glass': 'That case was for fires. Was there a fire?',
  'tamsin.fen': '…Fen?{p} Where did you hear that?',
  'sol.leaves': 'Out past the third ring the trees have no leaves. Like nobody finished them.',
  'dace.build': "Tonight it's {zone}. I can hear it already.",
  'dace.tape': 'Found it in the maze. Someone whispering. Take it, it scares me.',
  'tove.arrive': "Hi. I'm Tove. I think. Is that right?",
  'tove.copy.climb': 'I tried the wall. Like you.',
  'tove.copy.doors': 'I broke a door. Like you.',
  'tove.copy.sunset': 'I sat and watched it go down. Like you.',
  'tove.copy.talk': 'I talked to everyone. Like you.',
  'bram.wood': 'Wood…',
  'bram.enough': '…That\'s enough.',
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
