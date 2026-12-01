import type { SceneSite } from '../story/beat';
import type { EndingsBook } from '../story/book';
import { endingDef, type EndingNo } from '../story/endings';
import type { SceneId } from '../story/ids';
import { movieOf, playsMovie } from '../story/movies';
import type { SceneCall } from '../story/scene';
import type { BlackoutOpts } from '../ui/overlays';

// The endings' movies in the run (stage 10): an ending reached for the first time is held back while its movie plays, and
// then goes on exactly as it would have. The movie decides nothing, and skipping it goes on just the same. One at a time:
// an ending reached while a movie is pending is not this class's to play (the caller ignores it).
// The book has the ending from the moment it is reached, and owes its movie until that has ended (NG-2, story/book).

/** How the black after a movie starts: a cut (the movie ended black), staying for an exit or final ending's end screen. */
export function afterMovie(n: EndingNo): BlackoutOpts {
  return { cut: true, stay: endingDef(n).after !== 'ordinary' };
}

export class EndingMovies {
  /** The ending held back, and how it goes on once its movie is done. */
  private waiting: { n: EndingNo; then: () => void } | null = null;

  /**
   * `play` asks for a scene (CutscenePlayer.play), and `book` is the endings book as it stands. `seen` hears each
   * ending whose movie has ended, watched or skipped (NG-2): the session's book then owes it no longer.
   */
  constructor(
    private readonly play: (c: SceneCall) => void, private readonly book: () => EndingsBook,
    private readonly seen: (n: EndingNo) => void = () => {},
  ) {}

  /** The ending whose movie is playing or waiting, or null. */
  get pending(): EndingNo | null {
    return this.waiting?.n ?? null;
  }

  /**
   * Plays ending `n`'s movie when the book says it plays (playsMovie: not in it, or in it with the movie still owed)
   * and nothing is pending: `then` runs once, when it is done (skipped or not). True when it plays; false, and `then`
   * never runs, when it does not (the caller goes on as before). A `play` that throws (a site that cannot be placed)
   * is false, with nothing pending, and the movie is still owed.
   */
  reach(n: EndingNo, then: () => void, site: SceneSite): boolean {
    if (this.waiting !== null || !playsMovie(n, this.book())) return false;
    this.waiting = { n, then };
    try {
      this.play({ id: movieOf(n), site });
    } catch {
      this.waiting = null;
      return false;
    }
    return true;
  }

  /**
   * A scene finished (CutscenePlayer.onDone): the pending movie's is told seen, and runs its `then`. Any other id does
   * nothing. `played` is false for a movie given up before the scene player started it (Game.afterLastBullet): the
   * ending goes on all the same, and its movie is still owed. One the scene player started and could not place ends
   * as a skipped one does.
   */
  done(id: SceneId, played = true): void {
    const w = this.waiting;
    if (w === null || movieOf(w.n) !== id) return;
    this.waiting = null;
    if (played) this.seen(w.n);
    w.then();
  }
}
