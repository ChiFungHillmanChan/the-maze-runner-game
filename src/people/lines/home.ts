import { rescuedFlag } from '../husks';
import type { NpcId } from '../cast';
import type { Script, TalkNode } from '../talk';
import { CASS } from './cass';
import { FEN } from './fen';
import { IVO } from './ivo';
import { OREN } from './oren';

// The first talk with somebody you called by name and brought home by the lift (blind play, round 7: "she does not know,
// and I cannot say it", of Fen, who warned them off her pen as a stranger). They remember a voice, and what they kept
// saying as a Husk (story/script/s10), and you can say which it was. Fen's words were approved by the owner on
// 2026-12-28. The four are those the first name can be (story/lostName). It takes the place of the first meeting, whose
// "you're the new one" is untrue by then, and ends in its answers, which set `met.<id>`: so it is had once, and the rest
// of the script is as it was. Text only: nobody's voice says it.

interface Words {
  /** What they remember, and ask. */
  readonly remembers: readonly [string, string];
  /** What you say it was, and what they make of it. */
  readonly itWas: readonly [string, string];
  /** What they make of being home. */
  readonly home: string;
  /** The thanks, and who they are: said after either. */
  readonly thanks: readonly [string, string];
}

/** You say so to any of them. */
const YOU_ARE_HOME = "You're home now.";

const WORDS = {
  ivo: {
    remembers: ["You're the one who called me. For once in my life I came straight back.", "I'd been walking in circles, telling somebody the map was wrong. Was that you?"],
    itWas: ['It was me. "This map\'s wrong."', "Well, it is wrong. I've walked it in the dark now. I should know."],
    home: 'I know. I could smell the stew before the lift stopped.',
    thanks: ["Thank you. I'll only say it the once, or you'll want it every morning.", "Ivo. I'm a wayfinder. I go out through the gates, and I come back. Usually."],
  },
  cass: {
    remembers: ['You said my name. Out there, in the dark.', "I'd been asking for a number. I can't think why. Did I ask you?"],
    itWas: ['You did. "What number am I?"', "And you gave me a name instead. That's better."],
    home: "Yes. It's louder than I remember. I don't mind it.",
    thanks: ["I don't say much, so I'll say this slowly. Thank you.", "I'm Cass. I run the far side, out past where the others like to go."],
  },
  oren: {
    remembers: ['You. You shouted my name across half the maze.', 'I was listening for water. It never made a sound. Did I say so?'],
    itWas: ['You did. "The water still has no sound."', "Well, it hasn't. Somebody should see to that."],
    home: "I'd have found my own way. Give me another week.",
    thanks: ["I don't like owing people, so here it is, and we're even. Thank you.", "Oren. I'm a wayfinder. One of the fast ones, whatever anyone tells you."],
  },
  fen: {
    remembers: ["You're the one who called me. Out there. I heard my name and my feet stopped.", 'I kept asking for something. A drink, I think. Did I ask you?'],
    itWas: ['Iced lemon tea, less sweet.', "That's it. I don't even like lemon."],
    home: "So they tell me. The goats knew me. That's good enough.",
    thanks: ["Don't expect me to be nice to you for it. …Thank you. There. Said once.", "Fen. I keep the goats. Don't chase them, don't feed them, and don't give them names."],
  },
} as const satisfies Partial<Record<NpcId, Words>>;

/** `base` with the first talk of somebody brought home ahead of its first meeting, and that meeting's answers after it. */
function broughtHome(base: Script, w: Words): Script {
  const last = (said: string): TalkNode => ({ lines: [said, ...w.thanks], replies: base.nodes.intro.replies });
  return {
    ...base,
    openers: [{ when: { notFlag: `met.${base.npc}` }, node: 'home' }, ...base.openers],
    nodes: {
      ...base.nodes,
      home: { lines: [...w.remembers], replies: [{ text: w.itWas[0], next: 'homeItWas' }, { text: YOU_ARE_HOME, next: 'homeNow' }] },
      homeItWas: last(w.itWas[1]),
      homeNow: last(w.home),
    },
  };
}

/** The scripts of those who can be called home first, as they are once they have been. */
export const HOME: Readonly<Partial<Record<NpcId, Script>>> = Object.freeze({
  ivo: broughtHome(IVO, WORDS.ivo), cass: broughtHome(CASS, WORDS.cass), oren: broughtHome(OREN, WORDS.oren), fen: broughtHome(FEN, WORDS.fen),
});

/** The script of somebody brought home by the lift (`rescued.<id>` among the story's `flags`); null for anybody else. */
export const homeScript = (id: NpcId, flags: Readonly<Record<string, number>>): Script | null =>
  (Object.hasOwn(flags, rescuedFlag(id)) ? HOME[id] ?? null : null);
