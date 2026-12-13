import { expect, test } from 'vitest';
import { FIVE } from '../../src/story/grey';
import { arcadeAction, arcadeTick, finished, makeGame } from '../../src/story/greyGames';

test('all five start playable, never granting a memory for waiting', () => {
  for (const id of FIVE) {
    const game = makeGame(id);
    for (let t = 0; t < 1000; t++) arcadeTick(game, 0.03);
    expect(finished(game)).toBe(false);
  }
});

test('Jump Bun misses short, retries on its ledge, then makes four timed jumps', () => {
  const game = makeGame('jump');
  arcadeAction(game, 0);
  arcadeTick(game, .8);
  expect(game).toMatchObject({ ledge: 0 });
  for (const time of [.38, .68, .48, .75]) {
    arcadeTick(game, time);
    arcadeAction(game, 0);
    arcadeAction(game, 0); // no double jump
    expect(finished(game)).toBe(false);
    arcadeTick(game, .8);
  }
  expect(finished(game)).toBe(true);
});

test('Night Rally bumps at a cone and finishes a full circuit by changing lanes', () => {
  const game = makeGame('rally');
  arcadeAction(game, 0);
  arcadeAction(game, 1);
  arcadeTick(game, 1.5);
  expect(game).toMatchObject({ passed: 0 });
  for (const lane of [0, 1, 0, 0, 1, 1, 1, 0]) {
    arcadeAction(game, lane);
    arcadeTick(game, 1.5);
  }
  expect(finished(game)).toBe(true);
});

test('Pocket Pal asks for care, with no penalty for trying something else', () => {
  const game = makeGame('pal');
  arcadeAction(game, 2);
  expect(game).toMatchObject({ hearts: 0 });
  for (const button of [0, 2, 1, 2]) arcadeAction(game, button);
  expect(finished(game)).toBe(true);
});

test('Last Signal needs every wire aligned', () => {
  const game = makeGame('signal');
  for (const button of [0, 0, 0, 1, 1]) arcadeAction(game, button);
  expect(finished(game)).toBe(false);
  arcadeAction(game, 2);
  expect(finished(game)).toBe(true);
  arcadeAction(game, 0);
  expect(finished(game)).toBe(true);
});

test('the unfinished character cannot cross blocks or count a piece twice', () => {
  const game = makeGame('untitled');
  arcadeAction(game, 3); // obstacle
  expect(game).toMatchObject({ x: 1, y: 2 });
  for (const button of [1, 1, 1, 2, 1]) arcadeAction(game, button);
  expect(game).toMatchObject({ x: 1, y: 0, pieces: 1 });
  for (const button of [3, 3, 3, 3, 3, 2, 2, 2, 2, 0]) arcadeAction(game, button);
  expect(finished(game)).toBe(true);
});
