import { describe, expect, test, vi } from 'vitest';
import { EndingMovies, afterMovie } from '../../src/game/endingMovies';
import type { SceneSite } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import { BOOK_IDS } from '../../src/story/ids';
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
    expect(movies.reach('strike', then, S)).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith({ id: 'end.strike', site: S });
    expect(movies.pending).toBe('strike');
    expect(then).not.toHaveBeenCalled();
    movies.done('found'); // another scene: not the movie
    movies.done('end.crash');
    expect(then).not.toHaveBeenCalled();
    expect(movies.pending).toBe('strike');
    movies.done('end.strike');
    expect(then).toHaveBeenCalledOnce();
    expect(movies.pending).toBeNull();
    movies.done('end.strike'); // a second time: nothing more
    expect(then).toHaveBeenCalledOnce();
  });

  test('an ending in the book plays nothing: the caller goes on as before', () => {
    const { play, movies } = rig({ strike: { firstDay: 4, times: 1 } });
    const then = vi.fn();
    expect(movies.reach('strike', then, S)).toBe(false);
    expect(play).not.toHaveBeenCalled();
    expect(movies.pending).toBeNull();
    movies.done('end.strike');
    expect(then).not.toHaveBeenCalled();
  });

  test('the book is read as it stands at each reach', () => {
    const { play, movies, book } = rig();
    expect(movies.reach('crash', () => {}, S)).toBe(true);
    movies.done('end.crash');
    book.crash = { firstDay: 2, times: 1 }; // the ending went on, and was recorded
    expect(movies.reach('crash', () => {}, S)).toBe(false);
    expect(play).toHaveBeenCalledOnce();
  });

  test('NG-2: an ending in the book that still owes its movie plays it: Game writes an ending in the book as it is reached, before its movie', () => {
    const { play, movies } = rig({ strike: { firstDay: 4, times: 1, movieOwed: true } });
    expect(movies.reach('strike', () => {}, S)).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith({ id: 'end.strike', site: S });
  });

  test('NG-2: a movie that ended, watched or skipped, is told seen once, before the ending goes on; one given up unplayed is not', () => {
    const { movies, seen } = rig();
    movies.reach('strike', () => void seen.push('then'), S);
    expect(seen).toEqual([]); // not at the reach: a tab closed now still owes it
    movies.done('found');
    expect(seen).toEqual([]);
    movies.done('end.strike');
    expect(seen).toEqual(['seen strike', 'then']);
    movies.done('end.strike');
    expect(seen).toEqual(['seen strike', 'then']);
    // Given up without a frame of it shown (the last bullet's movie held back or not placed): the ending goes on, and
    // the movie is still owed.
    const unplayed = rig();
    unplayed.movies.reach('bin', () => void unplayed.seen.push('then'), S);
    unplayed.movies.done('end.bin', false);
    expect([unplayed.seen, unplayed.movies.pending]).toEqual([['then'], null]);
  });

  test("the egg's scene is end.late, like any other", () => {
    const { play, movies } = rig();
    const then = vi.fn();
    expect(movies.reach('late', then, S)).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith({ id: 'end.late', site: S });
    movies.done('end.late');
    expect(then).toHaveBeenCalledOnce();
  });

  test('a second ending while a movie is pending is refused, and never goes on through the movies', () => {
    const { play, movies } = rig();
    const then = vi.fn(), then2 = vi.fn();
    expect(movies.reach('strike', then, S)).toBe(true);
    expect(movies.reach('crash', then2, S)).toBe(false);
    expect(play).toHaveBeenCalledOnce();
    expect(movies.pending).toBe('strike');
    movies.done('end.crash');
    movies.done('end.strike');
    expect(then).toHaveBeenCalledOnce();
    expect(then2).not.toHaveBeenCalled();
  });

  test('a play that throws is no movie: nothing is pending, and the next ending can play', () => {
    const play = vi.fn<(c: SceneCall) => void>(() => {
      throw new Error('the anchor "site" is not placed');
    });
    const movies = new EndingMovies(play, () => ({}));
    const then = vi.fn();
    expect(movies.reach('strike', then, S)).toBe(false);
    expect(movies.pending).toBeNull();
    movies.done('end.strike');
    expect(then).not.toHaveBeenCalled();
    play.mockImplementation(() => {});
    expect(movies.reach('strike', then, S)).toBe(true);
  });

  test('the ending that goes on may reach the next at once', () => {
    const { movies } = rig();
    const order: string[] = [];
    movies.reach('strike', () => {
      order.push(`then, pending ${movies.pending}`);
      order.push(`next ${movies.reach('idle', () => {}, S)}`);
    }, S);
    movies.done('end.strike');
    expect(order).toEqual(['then, pending null', 'next true']);
    expect(movies.pending).toBe('idle');
  });
});

describe('afterMovie', () => {
  test('the black after a scene is a cut, and never stays: every ending goes on into a run (beta stage 01)', () => {
    for (const id of BOOK_IDS) expect(afterMovie(id), id).toEqual({ cut: true });
  });
});
