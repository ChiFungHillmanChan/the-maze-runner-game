import { aliveOn, homeAtDusk, keptOut } from './lives';
import type { RunnerHistory } from './rota';
import { runnerStatusOn, type RunnerSave } from './runner';
import type { PeopleSave } from './state';

// The runners' days behind the chart (C3), read from what the save keeps: the player's pass from the runner block, and
// the deaths and keep-outs from the story flags (lives.ts). Nothing here is saved; it is read again each time.

/**
 * The history of the days, read live from `r` and `people` (it follows them as they change): the player's run by day
 * (runnerStatusOn); a runner could run on a day when alive at its start and not kept out the dusk before, resting the
 * day after a night out (ruling P3-X4), the rota's and the chart's one rule; home at a dusk as lives.ts says.
 */
export function historyOf(r: RunnerSave, people: PeopleSave): RunnerHistory {
  return {
    player: (day) => runnerStatusOn(r, day),
    aliveOn: (id, day) => aliveOn(people, id, day) && !keptOut(people, id, day - 1),
    homeAtDusk: (id, day) => homeAtDusk(people, id, day),
  };
}
