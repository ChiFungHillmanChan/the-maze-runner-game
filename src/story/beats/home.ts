import { cellCenter } from '../../core/grid';
import type { World } from '../../core/world';
import { huskHomes } from '../../people/husks';
import { hasFlag, setFlag } from '../../people/state';
import type { Beat, Pt, StoryCtx, StoryCue, StoryHud, StoryInput } from '../beat';
import { hasEnding } from '../book';
import { burrowStart } from '../burrow';
import type { DeepState } from '../deep';
import { SUNK_FOR, homeStep, homeward, newHomeWatch, trackable } from '../homing';
import { F, remembers } from '../ids';
import { aim, targetSlot } from '../targets';

// Following a Husk home (stage 10, ending 13; Decisions 13 and 14). Near the end of each night the Husks walk back to
// their burrows (story/homing). Keep behind one that never had you tonight, out of the base and near as it sinks, and
// that is ending 13. With 13 in the book, the hole it left stays open a while for the burrow's beat ('Go down after it').
// Fen, once she remembers, gives one tip and points the guide at a Husk going home; she is not needed. A held night stops
// the walk home at its mark, but for the stolen-gun line's flight when a Husk's home is its only way on
// (DeepState.followHeld): there the Husks go on home, so the road to ending 7 can still be walked.

export const FEN_TIP = 'Fen said they all go home before dawn. Keep behind one, out of its sight.';
export const GOING_HOME = 'A Husk going home';

export function homeBeat(deep: DeepState): Beat {
  const watch = newHomeWatch();
  const slot = targetSlot();
  /** The world's Husk homes, each cell's centre: worked out once per world. */
  let world: World | null = null;
  let homes: readonly Pt[] = [];
  const homesOf = (w: World): readonly Pt[] => {
    if (w !== world) {
      world = w;
      homes = huskHomes(w).map(cellCenter);
    }
    return homes;
  };
  /** Fen's word counts: the Husks are going home and she has her memory back. */
  const fen = (c: StoryCtx): boolean => homeward(c.tp, deep.followHeld) && remembers(c.people.story.flags, 'fen');
  return {
    id: 'deep.home',
    step(c: StoryCtx, _inputs: readonly StoryInput[], out: StoryCue[]) {
      const hole = deep.sunk;
      if (hole && (hole.left -= c.dt) <= 0) deep.sunk = null;
      const spot = homeStep(watch, c, homesOf(c.world), out, deep.followHeld);
      if (spot) {
        if (hasEnding(c.book, 13)) deep.sunk = { x: spot.x, z: spot.z, left: SUNK_FOR };
        else {
          // The movie is filmed at the hole, looking the way the player came to it, and then below.
          const yaw = Math.atan2(spot.x - c.player.x, -(spot.z - c.player.z));
          out.push({ kind: 'ending', n: 13, site: { site: { x: spot.x, z: spot.z, yaw }, burrow: burrowStart() } });
        }
      }
      if (fen(c) && !hasFlag(c.people, F.fenTrack)) {
        setFlag(c.people, F.fenTrack, c.tp.day);
        out.push({ kind: 'toast', text: FEN_TIP });
      }
    },
    hud(c: StoryCtx): Partial<StoryHud> {
      if (!fen(c)) return {};
      const h = trackable(watch, c);
      return h ? { target: aim(slot, h.x, h.z, GOING_HOME) } : {};
    },
  };
}
