import type { SceneSite } from '../story/beat';
import type { EndingsBook } from '../story/book';
import type { BookId, SceneId } from '../story/ids';
import { movieTake, playsMovie } from '../story/movies';
import type { SceneCall } from '../story/scene';
import type { BlackoutOpts } from '../ui/overlays';

// The endings' scenes in the run (stage 10; beta stage 01 keys them by ending id): an ending reached for the first time
// is held back while its scene plays, and then goes on exactly as it would have. The scene decides nothing, and skipping
// it goes on just the same. One at a time: an ending reached while a scene is pending is not this class's to play (the
// caller ignores it).
// The book has the ending from the moment it is reached, and owes its movie until that has ended (NG-2, story/book).

/** How the black after a scene starts: a cut (the scene ended black). The run restarts under it, so it never stays. */
export function afterMovie(_id: BookId): BlackoutOpts {
  return { cut: true };
}

export class EndingMovies {
  /** The ending held back, and how it goes on once its movie is done. */
  private waiting: { id: BookId; then: () => void; scene: SceneId } | null = null;

  /**
   * `play` asks for a scene (CutscenePlayer.play), and `book` is the endings book as it stands. `seen` hears each
   * ending whose movie has ended, watched or skipped (NG-2): the session's book then owes it no longer.
   */
  constructor(
    private readonly play: (c: SceneCall) => void, private readonly book: () => EndingsBook,
    private readonly seen: (id: BookId) => void = () => {},
  ) {}

  /** The ending whose movie is playing or waiting, or null. */
  get pending(): BookId | null {
    return this.waiting?.id ?? null;
  }

  /**
   * Plays ending `id`'s scene when the book says it plays (playsMovie: not in it, or in it with the movie still owed)
   * and nothing is pending: `then` runs once, when it is done (skipped or not). True when it plays; false, and `then`
   * never runs, when it does not (the caller goes on as before). A `play` that throws (a site that cannot be placed)
   * is false, with nothing pending, and the movie is still owed.
   */
  reach(id: BookId, then: () => void, site: SceneSite): boolean {
    if (this.waiting !== null || !playsMovie(id, this.book())) return false;
    const scene = movieTake(id, site); // its own scene, or the take its site names (beta stage 11)
    this.waiting = { id, then, scene };
    try {
      this.play({ id: scene, site });
    } catch {
      this.waiting = null;
      return false;
    }
    return true;
  }

  /**
   * A scene finished (CutscenePlayer.onDone): the pending movie's is told seen, and runs its `then`. Any other id does
   * nothing. `played` is false for a movie given up before the scene player started it: the ending goes on all the same,
   * and its movie is still owed. One the scene player started and could not place ends
   * as a skipped one does.
   */
  done(id: SceneId, played = true): void {
    const w = this.waiting;
    if (w === null || w.scene !== id) return;
    this.waiting = null;
    if (played) this.seen(w.id);
    w.then();
  }
}
