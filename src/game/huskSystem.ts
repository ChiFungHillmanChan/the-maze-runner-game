import type { TimePoint } from '../core/clock';
import { learnName, loadNames, saveNames, type NamesBook } from '../core/keep';
import type { KV } from '../core/save';
import { huskLook, nameIdOf, ownerOf, type HuskOwner } from '../people/husks';
import { hasFlag, setFlag, type PeopleSave } from '../people/state';
import type { LogKind } from '../story/devlog';
import { rollIn } from '../story/huskRun';
import { huskName, isNameSource, learnedFlag, ringNames, sourceOwner, type NameSource } from '../story/huskNames';
import { NAME_LEARNED } from '../story/script/s10';
import type { StorySave } from '../story/state';
import type { NightFlow } from './nightFlow';
import type { RunSystem } from './system';

// The run's Husks as the beta has them (beta stage 06; spec §7.3, §7.6, §8.5, §17.8): the people cut this run rolled
// in as NPC_11+, the names learned (the run's flags and the names book), and, in the next parts, calling a name, the
// catches toward Stand-In and the base raid. Game builds it after the dev log, and later stages reach it as Game.husks.

/** The run's parts the Husk system reads and acts on. */
export interface HuskParts {
  seed: number;
  kv: KV | null;
  story: StorySave;
  people: PeopleSave;
  night: NightFlow;
  timePoint(): TimePoint;
  notify(text: string): void;
  /** The dev's log (game/betaLog): calls and catches go in with the Husk's owner as subject. */
  log: { logEvent(kind: LogKind, subject?: string, place?: string, n?: number): void };
}

export class HuskSystem implements RunSystem {
  /** The names book as this run knows it: loaded once, written through on every name learned. */
  private book: NamesBook;

  constructor(private readonly p: HuskParts) {
    this.book = loadNames(p.kv);
    rollIn(p.story.husks, p.people);
    p.night.lookOf = (id) => huskLook(id, p.story.husks.extra);
  }

  /** Whose Husk `id` is this run (NPC_11+ from the run's cut list), or null. */
  ownerOf(id: number): HuskOwner | null {
    return ownerOf(id, this.p.story.husks.extra);
  }

  /** The names in the book, as learned. */
  get learned(): readonly string[] {
    return this.book.learned;
  }

  /**
   * A name learned at `source` (§8.5): this stage's six places (beats/huskNames, through the `learn` cue), and every later
   * stage's own (the hooks named in story/huskNames NAME_SOURCES). Sets `learned.<name>` on the run, writes the names
   * book (it survives Reinstall), and says so (S18 name.learned) the first time this run. True when it was new to the run.
   */
  learn(source: NameSource): boolean {
    if (!isNameSource(source)) return false;
    const owner = sourceOwner(source), flag = learnedFlag(owner);
    const fresh = !hasFlag(this.p.people, flag);
    if (fresh) setFlag(this.p.people, flag, this.p.timePoint().day);
    const book = learnName(this.book, nameIdOf(owner));
    if (book !== this.book) {
      this.book = book;
      saveNames(this.p.kv, book);
    }
    if (fresh) this.p.notify(NAME_LEARNED.replace('{name}', huskName(owner)));
    return fresh;
  }

  /** The names the call ring offers now (story/huskNames ringNames). */
  ring(): HuskOwner[] {
    return ringNames(this.book.learned, this.p.people, this.p.story.husks.extra);
  }

  /** Each step: anyone stage 04 has cut (at the night's build) joins the run's Husks before the night rises. */
  step(): void {
    rollIn(this.p.story.husks, this.p.people);
  }

  dispose(): void {}
}
