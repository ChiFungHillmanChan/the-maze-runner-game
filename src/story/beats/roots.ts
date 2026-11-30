import { burntFlag } from '../../people/breakables';
import { hasFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryUse } from '../beat';
import { hasEnding } from '../book';
import { mission } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { ROOT_REACH, rightBurnt, rootWalls, type RootWall } from '../rootWalls';
import { aim, targetSlot } from '../targets';
import { socketSite } from './fire';

// The root walls (stage 6, spec 9.2, 9.5 and 15; the plan's Decisions 5-8): crouched at a root wall with a firebrand,
// while the root wall mission is open, the player sets it alight (the game's BreakSystem burns it, and sets its
// `burnt.root.n` flag when it is done). The right one, over the sealed door, plays the coreDoor scene, whose end opens
// the door and completes `kill`; an old save whose door is already open counts as burnt. A wrong one, lit this session,
// is ending 15 as its burn finishes. Once ending 15 is in the book, Wren's hint points the HUD at the right one.

/** The use's priority, as the fire beat's others had it. */
const USE_PRIORITY = 2;
const LABEL = 'The root wall over the sealed door';

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Whether `w` is burnt: its flag, or for the right one a core door already open. */
const burnt = (c: StoryCtx, w: RootWall): boolean =>
  hasFlag(c.people, burntFlag(w.id)) || (w.right && c.run.coreDoorOpen);

const killOpen = (c: StoryCtx): boolean => missionStatus('kill', c.people.story.flags, c.tp.day, c.book) === 'open';

export function makeRootBeats(): Beat[] {
  // What the beat keeps between frames, never in a save: the walls it set alight this session (burning until their flag
  // shows), and whether it has asked for the coreDoor scene.
  const memo = { lit: new Set<string>(), asked: false };
  const hint = targetSlot('kill');

  /** The wall a burn would take: the nearest still grown within reach, when it is not already burning; else null. */
  const burnable = (c: StoryCtx): RootWall | null => {
    if (!c.player.crouched || c.story.items.swings < 1 || !killOpen(c)) return null;
    let best: RootWall | null = null, bestD = Infinity;
    for (const w of rootWalls(c.world)) {
      const d = dist(c.player, w.at);
      if (d > ROOT_REACH || d >= bestD || burnt(c, w)) continue;
      best = w;
      bestD = d;
    }
    return best && !memo.lit.has(best.id) ? best : null;
  };

  const burn = (c: StoryCtx, out: StoryCue[]): void => {
    const w = burnable(c);
    if (!w) return;
    c.story.items.swings -= 1;
    memo.lit.add(w.id);
    out.push({ kind: 'ignite', id: w.id });
    out.push({ kind: 'sound', id: 'fire', at: { x: w.at.x, z: w.at.z } });
  };

  const beat: Beat = {
    id: 'roots',

    step(c, inputs, out) {
      const day = c.tp.day;
      const killDone = hasFlag(c.people, mission('kill'));
      for (const input of inputs) {
        if (input.kind === 'use' && input.use === 'burnRoot') burn(c, out);
        else if (input.kind === 'sceneDone' && input.id === 'coreDoor' && memo.asked && !killDone) {
          out.push({ kind: 'coreDoor' });
          completeMission(c.people, 'kill', day, undefined, c.book);
          memo.asked = false;
        }
      }

      // The right wall: a door already open completes the mission at once; a burnt wall plays the door's scene, once.
      const right = rightBurnt(c.people.story.flags, c.run.coreDoorOpen);
      if (!right) memo.asked = false; // a reload took the burn back: its scene never ends
      if (right && !hasFlag(c.people, mission('kill')) && killOpen(c)) {
        if (c.run.coreDoorOpen) completeMission(c.people, 'kill', day, undefined, c.book);
        else if (!memo.asked) {
          memo.asked = true;
          out.push({ kind: 'scene', id: 'coreDoor', site: { socket: socketSite(c.world).spot } });
        }
      }

      // A wrong wall lit this session: ending 15 as its burn finishes. A flag read from a save does nothing.
      if (memo.lit.size > 0) {
        let fired = false;
        for (const w of rootWalls(c.world)) {
          if (!memo.lit.has(w.id) || !hasFlag(c.people, burntFlag(w.id))) continue;
          memo.lit.delete(w.id);
          if (!w.right && !fired) {
            fired = true;
            out.push({ kind: 'ending', n: 15 });
          }
        }
      }
    },

    uses(c): readonly StoryUse[] {
      const w = burnable(c);
      if (!w) return [];
      return [{ use: 'burnRoot', x: w.at.x, z: w.at.z, reach: ROOT_REACH, priority: USE_PRIORITY, prompt: 'Set the root wall alight', verb: 'Burn' }];
    },

    hud(c) {
      if (!killOpen(c) || !hasEnding(c.book, 15)) return {};
      const { at } = rootWalls(c.world)[0];
      return { target: aim(hint, at.x, at.z, LABEL) };
    },

    props(c): readonly PropView[] {
      return rootWalls(c.world).map((w): PropView => ({
        id: 'roots', key: w.id, state: burnt(c, w) ? 'burnt' : 'grown', x: w.wall.x, z: w.wall.z, yaw: w.wall.yaw,
      }));
    },
  };
  return [beat];
}
