// The beta script's S5 (ending lines and cards), S5.1 and S5.2, from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the
// source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). A line missing from it
// is added to the script first, marked `(added by spine)`. Pure data.

import type { BookId } from '../ids';

/** A line said in an ending's scene, and the stage direction the script gives it, if any. */
export interface ScriptLine {
  text: string;
  /** The script's direction in brackets before the line: who says it, or when. */
  note?: string;
}

/** An ending's scene: its lines in order, a direction for a scene with no line, and its card line (S5). */
export interface EndingScript {
  lines: readonly ScriptLine[];
  /** A direction in the script that stands in for any line: "(asleep, no line)". */
  direction?: string;
  card: string;
}

/** S5: each ending's lines and card, keyed by ending id. */
export const S5: Readonly<Record<BookId, EndingScript>> = {
  nowall: { lines: [{ text: 'Fine. No walls. Happy now?' }, { text: '…A maze game with no walls. Is it still a maze game?' }, { text: 'Restoring the backup.', note: 'dusk, restoring' }], card: 'The maze lost.' },
  sunset: { lines: [{ text: 'Three years making this.{p} First time I think it looks good.' }], card: 'One thing in this game is finished.' },
  crash: { lines: [{ text: 'Why did that happen? I need to check the log.' }, { text: 'Oh, it was you. Why stack so much wood?', note: 'next dusk' }], card: 'Level_01 is not responding.' },
  write: { lines: [{ text: "That background…{p} I didn't write that." }, { text: '…You wrote it better than me.' }], card: "You have a name. They don't." },
  swap: { lines: [{ text: '…Who are you? Why am I in here?', note: 'the original dev, from inside the maze' }, { text: "It's cold in here." }], card: "You're them now." },
  double: { lines: [{ text: "The new protagonist works much better. Doesn't climb things." }], card: 'You were cut.' },
  bin: { lines: [{ text: 'Huh. Why is there one more item?' }], card: 'You were treated as trash.' },
  out: { lines: [], direction: 'asleep, no line', card: 'Without you, the test was faster.' },
  stay: { lines: [], direction: 'no line', card: 'They never finished a single game.' },
  first: { lines: [], direction: "no line; the tiny game's credits", card: 'The first game they made had an exit.' },
  white: { lines: [{ text: 'How does a bot have edit rights?', note: 'door tool' }, { text: "I didn't write you a background… there's nothing out there that can draw you.", note: '"Let me go"' }], card: "There's no place for you out there." },
  ship: { lines: [{ text: 'Test complete. Everything passed.' }, { text: '…Thanks, bot.' }, { text: 'Not perfect. Good enough to ship.', note: 'not clean' }, { text: 'Sorry.', note: 'knows' }], card: 'You were a very good test program.' },
  all: { lines: [{ text: "No cap. The game's going to be a mess." }, { text: '…Let it be a mess.' }], card: 'Nobody was cut.' },
  coop: { lines: [{ text: 'Your walls are ugly.' }, { text: '…Keeping them.' }, { text: 'Like my first one.', note: 'seen first' }], card: 'Co-developed by: you.' },
  strike: { lines: [{ text: "Why isn't anyone moving?" }, { text: '…What do you all want?' }], card: 'Build failed: all characters unresponsive.' },
  clear: { lines: [{ text: 'A game with nobody in it. Is it still a game?' }, { text: "…I'm done." }], card: 'Just you.' },
  idle: { lines: [{ text: 'No response?' }, { text: "…I'll deal with you after lunch." }], card: 'Test not started.' },
  axed: { lines: [{ text: "The bot's farming…" }, { text: 'Forget it.' }], card: 'Nobody will open this file again.' },
  scare: { lines: [{ text: '…No way.' }, { text: "I'm reinstalling." }], card: "They weren't ready." },
  dc: { lines: [{ text: "You disconnected. The whole build's broken." }], card: 'Build interrupted.' },
  late: { lines: [{ text: "You're a week late. I used another bot." }], card: 'It got done without you.' },
};

/** S5.1: the dev's line on night 7 that teaches Co-Developer's way to Everyone. */
export const COOP_CAP = "The cap isn't mine to decide. The board decides… and _cut/ still has people in it.";

/** S5.2: the endings' scene texts that are not the dev's, keyed by script id. `{n}` and `{pct}` are filled by code. */
export const S5_TEXTS: Readonly<Record<string, string>> = {
  'ship.notes': '`EMPTIED  _cut/ (11 items)` (count = items actually emptied)',
  'all.notes': '`REMOVED  Roster cap.`',
  'double.notes': '`REMOVED  Protagonist.` / `ADDED    Protagonist (v0.2 restored).`',
  'clear.notes': '`REMOVED  All characters (reason: deleted by test bot).`',
  'strike.error': '`ERROR  All characters unresponsive.`',
  'bin.bar': '`Emptying _cut/ ({n} items)`',
  'crash.text': '`Level_01 is not responding.`',
  'scare.window': 'Title `Uninstalling` · body `Removing The Maze of Forgotten Names…` · bar label `{pct}%` (moves 1% every 1.5 s, then the card)',
  'axed.folder': 'Folder name `forgotten_names_final_v3` · `Last modified: 3 days ago`',
  'out.log': '`Bot disconnected. Test ran a lot faster.`',
  'first.credits': '`MAZE!!` · `Made by mzkid99` · `Thanks for playing!` · `(c) 2009`',
  'coop.credits': '`Developed by` · `the dev` · `{name or "Protagonist (unnamed)"}`',
  'late.board': 'seven slips titled `Patch 0.7.1` … `Patch 0.7.7`, the last `REMOVED  Test bot (unresponsive 7 days).`',
};
