// The beta script's S14 (the script pages, 1–7), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The
// script is the source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). Page 7 is
// printed by the terminal: `{typed name}` and `{typed line}` are filled by code. Pure data.

/** A page of the build's script, as S14 has it: its title in quotes, and its words. */
export interface ScriptPage {
  readonly title: string;
  readonly text: string;
}

/** Pages 1 to 6 (index 0 is page 1). */
export const S14: readonly ScriptPage[] = [
  {
    title: 'Protagonist, v0.1',
    text: 'Grew up by the sea with an older sister, Lena, who patched everyone up. Father ran the camp. Set the box code with the team on day one: L, I, C, O. Afraid of heights. (Cut: afraid of heights. Needs to climb.)',
  },
  {
    title: 'Protagonist, v0.2 — REMY',
    text: 'Remy. City kid. Worked for a café owner who only drank iced lemon tea. Little brother Kit, always climbing things. Was nearly out once; got cut before the last scene. (Note: Remy too similar to v0.1? Start over.)',
  },
  {
    title: 'Cast list, v0.1 (draft)',
    text: 'twenty names, nine struck through by hand: Ivo, Cass, Oren, Juno, Bram, Ewan, Fen, Wren, Arlo. Margin: "too many. cut to ten."',
  },
  {
    title: 'The lift',
    text: "v0.1: the protagonist arrives in the lift. v0.2: no. Wake in your own room. The lift is for everyone else. Cut characters go to _cut/ under the lift. Don't let the test bot down there.",
  },
  {
    title: 'Exit',
    text: '// TODO. Something with a big door. Everyone walks out? Too many to animate. Revisit.',
  },
  {
    title: 'Why',
    text: "I keep starting games and not finishing them. This one I'll finish. Seven days to the demo. If it's not done by then I'll ship it anyway.",
  },
];

/** Page 7, as the terminal prints it: two lines with the typed words, and the dev's footer. */
export const PAGE_SEVEN = { name: 'Name: {typed name}', background: 'Background: {typed line}', footer: '(not mine)' } as const;

/** Page 7's two lines, filled. */
export function pageSeven(name: string, line: string): readonly [string, string, string] {
  return [PAGE_SEVEN.name.replace('{typed name}', name), PAGE_SEVEN.background.replace('{typed line}', line), PAGE_SEVEN.footer];
}
