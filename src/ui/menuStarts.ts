import type { PlayerBody, SaveData } from '../core/save';
import { pickForNew, pickForSave, type PickDeps } from './startPick';

// The menus' run starts, from the click to startRun: the graphics card where it is due, the start pick, the body kept
// on a Continue's slot, then the run, in enterRun's gesture. A New Game goes straight on to the opening: there is no
// chapter pick and no name (beta spec §2, §10.3). main.ts wires them to the title and the end screen; here they are pure, so Node can check the body picked is
// the one the run is built with.

/** What the starts need from main.ts. */
export interface MenuStartDeps {
  pick: PickDeps;
  /** The first-start card before a title start, when it is due (flow.firstStart): `go` runs on its Play, or at once. */
  firstStart(go: () => void): void;
  /** main.ts enterRun: the gesture's sound and full screen, then `build` a painted frame later. */
  enterRun(build: () => void): void;
  /** main.ts startRun, as a menu calls it: a New Game on `seed` with `body`, or a Continue of `save`. */
  startRun(slot: number, seed: number, save?: SaveData | null, reload?: null, body?: PlayerBody): void;
  /** The seed a New Game is built on, from the title's seed field as typed (empty: a random one). */
  seed(text: string): number;
  /** The save in `slot` as stored now, or null. */
  load(slot: number): SaveData | null;
  /** Keeps `body` on the save in `slot` (saveBody), and returns the save as kept. */
  keepBody(slot: number, save: SaveData, body: PlayerBody): SaveData;
  /** The save went bad since the title came up: the title again. */
  lost(): void;
}

export interface MenuStarts {
  /** The title's New Game in `slot`, on the seed field's `seedText`. */
  newGame(slot: number, seedText: string): void;
  /** The title's Continue of `slot`. */
  continueGame(slot: number): void;
  /** The end screen's New Game, in the won run's `slot`: the pick asks again, with no card before it. */
  again(slot: number, seedText: string): void;
}

export function menuStarts(d: MenuStartDeps): MenuStarts {
  const fresh = (slot: number, seedText: string): void =>
    pickForNew(d.pick, (body) => d.enterRun(() => d.startRun(slot, d.seed(seedText), null, null, body)));
  return {
    newGame: (slot, seedText) => d.firstStart(() => fresh(slot, seedText)),
    continueGame: (slot) =>
      d.firstStart(() => {
        const save = d.load(slot);
        if (save) pickForSave(d.pick, save, (body) => d.keepBody(slot, save, body), (next) => d.enterRun(() => d.startRun(slot, next.seed, next)));
        else d.lost();
      }),
    again: fresh,
  };
}
