// The free smoke's stand-in for Jev: a fixed rule for each type of player, no API. It picks what to do and nothing
// else, so a smoke run says whether the game and this test hold together, and nothing about what players feel.

/** How much each type likes each kind of thing to do. What is not named counts 1. */
const LIKES = {
  follower: { wasd: 9, trail: 8, use: 6, reply: 5, person: 4, home: 2, journal: 2, close: 6, wander: 0.5, goof: 0.2, wait: 0.5, leave: 0.3 },
  messer: { goof: 4, gate: 4, explore: 6, use: 5, wander: 3, person: 2, reply: 2, leave: 2, close: 6, trail: 0.5, journal: 0.4, home: 0.3, wait: 0.3 },
  analyser: { btn: 4, journal: 4, hints: 3, place: 4, use: 5, person: 4, reply: 6, spot: 2, close: 2, trail: 2, goof: 0.2, wait: 0.5, leave: 0.2 },
  lost: { arrows: 3, wander: 4, wait: 3, home: 2, back: 4, use: 3, person: 2, reply: 3, leave: 1.5, close: 4, trail: 1.5, explore: 2 },
};

export const rules = {
  name: 'rules', judges: false,
  /** Answers only the question of what to do next, as chances over the options. */
  async ask(_state, _questions, options, P) {
    const weights = options.map(([id, words]) => (LIKES[P.type][id.split(':')[0]] ?? 1) * (/already|before|just did/.test(words) ? 0.3 : 1));
    return { act: { probabilities: Object.fromEntries(weights.map((w, i) => ['o' + i, w])) } };
  },
};
