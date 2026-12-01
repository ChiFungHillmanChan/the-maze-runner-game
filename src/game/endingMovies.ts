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

/** How the black after a movie starts: a cut (the movie ended black), staying for an exit or final ending's end screen. */
export function afterMovie(n: EndingNo): BlackoutOpts {
  return { cut: true, stay: endingDef(n).after !== 'ordinary' };
}

export class EndingMovies {
  /** The ending held back, and how it goes on once its movie is done. */
  private waiting: { n: EndingNo; then: () => void } | null = null;

  /** `play` asks for a scene (CutscenePlayer.play), and `book` is the endings book as it stands. */
  constructor(private readonly play: (c: SceneCall) => void, private readonly book: () => EndingsBook) {}

  /** The ending whose movie is playing or waiting, or null. */
  get pending(): EndingNo | null {
    return this.waiting?.n ?? null;
  }

  /**
   * Plays ending `n`'s movie when it is not in the book and nothing is pending: `then` runs once, when it is done
   * (skipped or not). True when it plays; false, and `then` never runs, when it does not (the caller goes on as before).
   * A `play` that throws (a site that cannot be placed) is false, with nothing pending. `unseen` is the caller's own
   * answer to "not in the book", where it has written the ending in already: Game records an ending the moment it is
   * reached, and passes whether the book lacked it just before.
   */
  reach(n: EndingNo, then: () => void, site: SceneSite, unseen: boolean = playsMovie(n, this.book())): boolean {
    if (this.waiting !== null || !unseen) return false;
    this.waiting = { n, then };
    try {
      this.play({ id: movieOf(n), site });
    } catch {
      this.waiting = null;
      return false;
    }
    return true;
  }

  /** A scene finished (CutscenePlayer.onDone): the pending movie's runs its `then`. Any other id does nothing. */
  done(id: SceneId): void {
    const w = this.waiting;
    if (w === null || movieOf(w.n) !== id) return;
    this.waiting = null;
    w.then();
  }
}
