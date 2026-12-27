// What a player has understood so far, asked at 5, 15, 30, 60 and 88 minutes. They answer from what they read and heard.
const choice = (instructions, criteria) => ({ type: 'choice', instructions, criteria });
const yesNo = (instructions) => ({ type: 'noul', instructions });

/** The right answer to each question about the story. */
export const TRUTH = { who: 'bot', voice: 'dev', goal: 'endings', maze: 'level', husks: 'cut', night: 'build' };

const AS = 'Answer as this player would, using only `everything_the_player_read_or_heard`. If it does not tell them, choose the cannot-tell answer. ';
const QUESTIONS = {
  who: choice(AS + 'Who are you in this game?', { bot: 'A test bot, or somebody being taken for a test bot, inside a game that is still being made', survivor: 'A survivor with no memory who lives in a camp with others', prisoner: 'A prisoner or test subject locked in a real maze', none: 'Cannot tell' }),
  voice: choice(AS + 'Who is the voice called "dev"?', { dev: 'The person making this game, who watches you and changes things', camp: 'Someone who lives in the camp', computer: 'A computer or AI that runs the maze', none: 'Cannot tell' }),
  goal: choice(AS + 'What is the whole game about, what are you trying to reach in the end?', { endings: 'Obey or disobey the developer’s list and see which of many endings you reach', escape: 'Find the way out of the maze', survive: 'Stay alive night after night against the creatures', chores: 'Do daily chores and talk to the people in the camp', none: 'Cannot tell' }),
  maze: choice(AS + 'What is the maze for?', { level: 'It is the developer’s unfinished game level, which they rebuild to test you', prison: 'It is a prison somebody built to hold these people', puzzle: 'It is a puzzle to be solved to win', scenery: 'It is just there, with no purpose given', none: 'Cannot tell' }),
  husks: choice(AS + 'What are the Husks, the pale faceless creatures?', { cut: 'Characters the developer cut from the game', monsters: 'Ordinary monsters or infected people that live in the maze', guards: 'Guards who keep people in', none: 'Cannot tell, or has not met them' }),
  night: choice(AS + 'What happens at 21:00 each day?', { build: 'The developer puts out a new build: walls move and what you did gets patched', night: 'Night falls and it gets dangerous, no more is known', none: 'Cannot tell' }),
  explain: yesNo('Could this player explain the story of the game to a friend in two correct sentences?'),
  reasonMaze: yesNo('Does this player have a clear reason, given by the game, to walk into the maze?'),
  care: yesNo('Does this player care about any of the people in the camp by now?'),
  recommend: yesNo('Would this player recommend the game to a friend?'),
  worst: choice('Judging from `last_moments` and `everything_the_player_read_or_heard`, what bothers this player most about the game?', { aim: 'Not knowing what to do or why', story: 'Not understanding the story', text: 'Too many words, boxes and terms at once', empty: 'Walking a lot with little to see or do on the way', same: 'The maze: corridors look alike and it is easy to get lost', chores: 'The tasks feel like dull errands', hard: 'It is too hard or punishing', controls: 'Controls, camera or menus get in the way', nothing: 'Nothing much, they enjoy it' }),
};

/** One quiz. A choice comes back as { c: chosen, p: chance of the right answer }, a yes or no as a number 0 to 1. */
export async function quiz(ask, P, story, memory, minutes) {
  const seen = story.slice();
  while (JSON.stringify(seen).length > 26000) seen.splice(Math.floor(seen.length * 0.35), 5); // too long to send: the middle goes first
  const answers = await ask({ player: P.text, minutes_played: +minutes.toFixed(1), everything_the_player_read_or_heard: seen, last_moments: memory.slice(-8) }, QUESTIONS);
  return Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, a.type === 'choice'
    ? { c: a.choice, p: a.probabilities[TRUTH[k]] ?? null, w: k === 'worst' ? a.probabilities : undefined }
    : +a.noul.toFixed(3)]));
}
