import { describe, expect, test, vi } from 'vitest';
import { EndingMovies, afterMovie } from '../../src/game/endingMovies';
import type { SceneSite } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import type { SceneCall } from '../../src/story/scene';

// The endings' movies in the run (stage 10, Task 1; Review Focus 1): an ending not in the book is held back while its
// movie plays, once, and one in the book is not.

const S: SceneSite = { site: { x: 2, z: 3, yaw: 0 } };

function rig(book: EndingsBook = {}) {
  const play = vi.fn<(c: SceneCall) => void>();
  /** Each movie told seen (NG-2), and what else had happened by then. */
  const seen: string[] = [];
  return { play, movies: new EndingMovies(play, () => book, (n) => void seen.push(`seen ${n}`)), book, seen };
}

describe('EndingMovies', () => {
  test("an ending not in the book plays its movie, and goes on once when the movie's own scene is done", () => {
    const { play, movies } = rig();
    const then = vi.fn();
    expect(movies.pending).toBeNull();
    expect(movies.reach(13, then, S)).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith({ id: 'end13', site: S });
    expect(movies.pending).toBe(13);
    expect(then).not.toHaveBeenCalled();
    movies.done('found'); // another scene: not the movie
    movies.done('end10');
    expect(then).not.toHaveBeenCalled();
    expect(movies.pending).toBe(13);
    movies.done('end13');
    expect(then).toHaveBeenCalledOnce();
    expect(movies.pending).toBeNull();
    movies.done('end13'); // a second time: nothing more
    expect(then).toHaveBeenCalledOnce();
  });

  test('an ending in the book plays nothing: the caller goes on as before', () => {
    const { play, movies } = rig({ 13: { firstDay: 4, times: 1 } });
    const then = vi.fn();
    expect(movies.reach(13, then, S)).toBe(false);
    expect(play).not.toHaveBeenCalled();
    expect(movies.pending).toBeNull();
    movies.done('end13');
    expect(then).not.toHaveBeenCalled();
  });

  test('the book is read as it stands at each reach', () => {
    const { play, movies, book } = rig();
    expect(movies.reach(10, () => {}, S)).toBe(true);
    movies.done('end10');
    book[10] = { firstDay: 2, times: 1 }; // the ending went on, and was recorded
    expect(movies.reach(10, () => {}, S)).toBe(false);
    expect(play).toHaveBeenCalledOnce();
  });

  test('NG-2: an ending in the book that still owes its movie plays it: Game writes an ending in the book as it is reached, before its movie', () => {
    const { play, movies } = rig({ 13: { firstDay: 4, times: 1, movieOwed: true } });
    expect(movies.reach(13, () => {}, S)).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith({ id: 'end13', site: S });
  });

  test('NG-2: a movie that ended, watched or skipped, is told seen once, before the ending goes on; one given up unplayed is not', () => {
    const { movies, seen } = rig();
    movies.reach(13, () => void seen.push('then'), S);
    expect(seen).toEqual([]); // not at the reach: a tab closed now still owes it
    movies.done('found');
    expect(seen).toEqual([]);
    movies.done('end13');
    expect(seen).toEqual(['seen 13', 'then']);
    movies.done('end13');
    expect(seen).toEqual(['seen 13', 'then']);
    // Given up without a frame of it shown (the last bullet's movie held back or not placed): the ending goes on, and
    // the movie is still owed.
    const unplayed = rig();
    unplayed.movies.reach(6, () => void unplayed.seen.push('then'), S);
    unplayed.movies.done('end6', false);
    expect([unplayed.seen, unplayed.movies.pending]).toEqual([['then'], null]);
  });

  test("ending 6's movie is end6, like any other", () => {
    const { play, movies } = rig();
    const then = vi.fn();
    expect(movies.reach(6, then, S)).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith({ id: 'end6', site: S });
    movies.done('end6');
    expect(then).toHaveBeenCalledOnce();
  });

  test('a second ending while a movie is pending is refused, and never goes on through the movies', () => {
    const { play, movies } = rig();
    const then = vi.fn(), then2 = vi.fn();
    expect(movies.reach(13, then, S)).toBe(true);
    expect(movies.reach(10, then2, S)).toBe(false);
    expect(play).toHaveBeenCalledOnce();
    expect(movies.pending).toBe(13);
    movies.done('end10');
    movies.done('end13');
    expect(then).toHaveBeenCalledOnce();
    expect(then2).not.toHaveBeenCalled();
  });

  test('a play that throws is no movie: nothing is pending, and the next ending can play', () => {
    const play = vi.fn<(c: SceneCall) => void>(() => {
      throw new Error('the anchor "site" is not placed');
    });
    const movies = new EndingMovies(play, () => ({}));
    const then = vi.fn();
    expect(movies.reach(13, then, S)).toBe(false);
    expect(movies.pending).toBeNull();
    movies.done('end13');
    expect(then).not.toHaveBeenCalled();
    play.mockImplementation(() => {});
    expect(movies.reach(13, then, S)).toBe(true);
  });

  test('the ending that goes on may reach the next at once', () => {
    const { movies } = rig();
    const order: string[] = [];
    movies.reach(13, () => {
      order.push(`then, pending ${movies.pending}`);
      order.push(`next ${movies.reach(9, () => {}, S)}`);
    }, S);
    movies.done('end13');
    expect(order).toEqual(['then, pending null', 'next true']);
    expect(movies.pending).toBe(9);
  });
});

describe('afterMovie', () => {
  test("the black after a movie is a cut; it stays for an exit or final ending's end screen", () => {
    expect(afterMovie(13)).toEqual({ cut: true, stay: false });
    for (const n of [9, 10, 11, 12, 14, 15, 16, 17, 18, 19] as const) expect(afterMovie(n), String(n)).toEqual({ cut: true, stay: false });
    for (const n of [2, 5, 6, 20, 1, 3, 4, 7, 8] as const) expect(afterMovie(n), String(n)).toEqual({ cut: true, stay: true });
  });
});
