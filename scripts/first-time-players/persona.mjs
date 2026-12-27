// Who the players are. Player `i` is always the same person, so two runs can be compared player by player.

/** A small seeded random number generator (mulberry32): 0 up to 1. */
export const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** words: the most they read of one screen. scroll: how likely they find that a box scrolls. base: seconds to decide. notice: share of passing captions they catch. */
const TYPES = {
  follower: { say: 'Likes to follow instructions. Looks for what the game asks and does it step by step, in order.', reads: 'reads most of what is written', words: 70, scroll: 0.35, base: 2, notice: 0.85 },
  messer: { say: 'Just plays around. Does not care about tasks; tries silly things, breaks things, goes where they should not go, to see what happens.', reads: 'skims, rarely reads more than a line', words: 24, scroll: 0.12, base: 0.8, notice: 0.6 },
  analyser: { say: 'Likes to analyse everything. Reads all text, checks menus, looks for hidden meaning, tests theories.', reads: 'reads everything', words: 190, scroll: 0.65, base: 3.5, notice: 0.95 },
  lost: { say: 'Does not really know what to do in games. Easily unsure, does not know usual game keys or habits, tries whatever seems obvious.', reads: 'reads a bit but often does not get what it means', words: 40, scroll: 0.1, base: 4, notice: 0.6 },
};
export const KINDS = Object.keys(TYPES);

const EXPERIENCE = { pc: 'Plays PC games often.', phone: 'Mostly plays phone games, rarely on a PC.', none: 'Almost never plays games.' };
const PATIENCE = { low: 'Has little patience; many other games and videos are one click away.', medium: 'Has normal patience.', high: 'Is patient and gives a new game a fair chance.' };

/** Player `i`. The order of the draws is part of who they are: do not change it, or old runs stop being comparable. */
export function persona(i) {
  const r = rng(7919 * (i + 1)), type = KINDS[i % 4], T = TYPES[type];
  const u = r(), v = r(), w = r(), z = r();
  const exp = type === 'lost' ? (u < 0.35 ? 'phone' : 'none') : u < 0.55 ? 'pc' : u < 0.9 ? 'phone' : 'none';
  const eng = v < 0.6 ? 'fluent' : 'second';
  const patience = w < 0.34 ? 'low' : w < 0.67 ? 'medium' : 'high';
  const wpm = Math.round((eng === 'fluent' ? 235 : 140) * (0.85 + 0.3 * r()));
  const big = r() < 0.5;
  const scroll = r() < T.scroll;
  return {
    i, type, exp, eng, patience, wpm, words: T.words, scroll, base: T.base, notice: T.notice,
    nav: { pc: 0.92, phone: 0.8, none: 0.65 }[exp], // how well they find their way back through the maze
    who: z < 0.5 ? 'Man' : 'Woman', w: big ? 1920 : 1536, h: big ? 950 : 735,
    text: [
      T.say, EXPERIENCE[exp], `${T.reads[0].toUpperCase()}${T.reads.slice(1)}.`,
      eng === 'fluent' ? 'Fluent in English.' : 'English is their second language and they read it slowly.', PATIENCE[patience],
    ].join(' '),
  };
}

/** The maze player `i` gets: the same one in every run. */
export const mazeSeed = (i) => Math.imul(i + 1, 2654435761) >>> 0;
