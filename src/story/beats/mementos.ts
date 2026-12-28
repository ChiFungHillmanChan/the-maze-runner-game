import { hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, StoryUse } from '../beat';
import { learnedFlag, sourceOwner } from '../huskNames';
import { KEEPSAKE_PRIORITY } from '../memories';
import {
  MEMENTOS, MEMENTOS_BACK, MEMENTO_KEEP, MEMENTO_REACH, canPutBack, mementoDay, mementoItem, mementoSpots, mementoToTake, mementoWalk, mementosBack,
  newMementoRun,
} from '../mementos';
import { LOOP_UI } from '../script/s18loop';
import { doneOn } from '../todos';

// TODO 4 (beta 15d; story/mementos): the six landmark mementos, each knocked off by its landmark. Take one (one at a
// time; its zone on the HUD's items line), put it back on its own landmark; taking one of the three that are a Husk's
// name's place teaches the name (the `learn` cue, as looking closer did). The fifth put back on day 4 logs the line
// done, and `todo_fast` too when there was no stop between the first taken and the fifth put back (§6).

export function mementosBeat(): Beat {
  const run = newMementoRun();
  return {
    id: 'mementos',
    uses(c): readonly StoryUse[] {
      mementoDay(run, c.tp.day);
      const spots = mementoSpots(c.world);
      if (run.carried !== null) {
        if (c.tp.day !== 4 && run.held < MEMENTO_KEEP) return [];
        const p = spots[run.carried].place;
        return [{ use: 'mementoPut', x: p.x, z: p.z, reach: MEMENTO_REACH, priority: KEEPSAKE_PRIORITY, ...LOOP_UI.put }];
      }
      const out: StoryUse[] = [];
      spots.forEach((s, i) => {
        if (!run.back[i]) out.push({ use: 'mementoTake', x: s.lies.x, z: s.lies.z, reach: MEMENTO_REACH, priority: KEEPSAKE_PRIORITY, ...LOOP_UI.take });
      });
      return out;
    },
    step(c, inputs, out) {
      mementoDay(run, c.tp.day);
      mementoWalk(run, c.player.x, c.player.z, c.dt);
      const spots = mementoSpots(c.world);
      for (const input of inputs) {
        if (input.kind !== 'use') continue;
        if (input.use === 'mementoTake') {
          const i = mementoToTake(run, spots, c.player.x, c.player.z);
          if (i === null) continue;
          run.carried = i;
          run.started = true;
          const source = MEMENTOS[i].source;
          if (source !== null && !hasFlag(c.people, learnedFlag(sourceOwner(source)))) out.push({ kind: 'learn', source });
        } else if (input.use === 'mementoPut' && run.carried !== null && canPutBack(run, spots, c.player.x, c.player.z)) {
          run.back[run.carried] = true;
          setFlag(c.people, `survey.memory.${run.carried}`, c.tp.day);
          run.carried = null;
          if (c.tp.day !== 4) out.push({ kind: 'toast', text: LOOP_UI.back });
          if (c.tp.day === 4 && mementosBack(run) === MEMENTOS_BACK && (c.dev === undefined || !doneOn(c.dev, 'todo.4.a', 4))) {
            out.push({ kind: 'log', log: 'todo', subject: 'todo.4.a' });
            if (!run.stopped) out.push({ kind: 'log', log: 'todo_fast', subject: 'todo.4.a' });
          }
        }
      }
    },
    hud(c) {
      let mementoTarget: { x: number; z: number; returning: boolean } | undefined;
      if (c.tp.day === 4 && mementosBack(run) < MEMENTOS_BACK) {
        const spots = mementoSpots(c.world);
        if (run.carried !== null) mementoTarget = { ...spots[run.carried].place, returning: true };
        else {
          let best = Infinity;
          spots.forEach(({ lies }, i) => {
            const distance = Math.hypot(c.player.x - lies.x, c.player.z - lies.z);
            if (!run.back[i] && distance < best) {
              best = distance;
              mementoTarget = { ...lies, returning: false };
            }
          });
        }
      }
      return {
        ...(mementoTarget ? { mementoTarget } : {}),
        ...(run.carried === null ? {} : { items: mementoItem(run.carried) }),
        ...(c.tp.day === 4 ? { testCount: { id: 'todo.4.a', current: mementosBack(run), total: MEMENTOS_BACK } } : {}),
      };
    },
    props(c): readonly PropView[] {
      const spots = mementoSpots(c.world), out: PropView[] = [];
      spots.forEach((s, i) => {
        if (run.carried === i) return;
        const at = run.back[i] ? s.place : s.lies;
        out.push({ id: 'keepsake', key: `memento.${i}`, state: 'small', x: at.x, z: at.z, yaw: 0 });
      });
      return out;
    },
  };
}
