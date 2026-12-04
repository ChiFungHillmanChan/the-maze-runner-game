import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import type { Game } from '../game/Game';
import { burrowStart } from '../story/burrow';
import { CONSOLE_SPOT, bedsOf } from '../story/cutBeds';
import type { SceneSite } from '../story/beat';
import { exitSites } from '../story/exitStand';
import { greySite } from '../story/grey';
import type { BookId, SceneId } from '../story/ids';
import { movieSite } from '../story/movies';
import { filmScene, frames, jump, upAgain } from './shots';

// The Up, Down and Out endings' key frames (beta stage 11): each ending's scene held at its picture, through the run's
// own cutscene player, as the run would film it (the run's anchors under the ending's own site). Shot only when named
// (?only=end-...): never in the default run, so the run's views and their order stay as they were. ?view=third for
// third person: Write Yourself and Swap show your body there; the rest are filmed as written in both views.

export const END_VIEWS = [
  'end-nowall', 'end-nowall-rise', 'end-sunset', 'end-crash', 'end-write', 'end-write-back', 'end-swap', 'end-double-board', 'end-double-room',
  'end-double-bed', 'end-double-caught', 'end-bin', 'end-out', 'end-stay', 'end-first', 'end-white',
] as const;
export type EndView = (typeof END_VIEWS)[number];

type View = (game: Game) => Promise<(() => Promise<void>) | void>;

const DAY: TimePoint = { day: 2, phase: 'day', t: CONFIG.DAY * 0.4 };
const DUSK: TimePoint = { day: 2, phase: 'dusk', t: 10 };
const NIGHT: TimePoint = { day: 2, phase: 'night', t: 30 };

type Spot = { x: number; z: number; yaw: number };

/**
 * Ending `id`'s scene (or `scene`), at `at` s, at `tp`, filmed at the run's anchors under `own`. `below`, for the three
 * whose beat is below the roots (the burrow's): stood where its trigger has you (being below is where you stand: the
 * burrow's beat goes below as you are there), a few frames for the cave's props, then up again after.
 */
const film = (id: BookId, at: number, tp: TimePoint, own?: SceneSite, below?: () => Spot, scene: SceneId = `end.${id}`): View => async (game) => {
  await jump(game, tp);
  const p = game.player;
  if (below) {
    Object.assign(p, { ...below(), pitch: 0 });
    game.night.lanternOn = true; // the cave's rule: the lantern at any hour while its oil lasts
    await frames(3);
  }
  const site = movieSite(id, own, { player: { x: p.x, z: p.z, yaw: p.yaw }, lift: 0, exit: exitSites(game.world.exit), people: [] });
  const release = await filmScene(game, { id: scene, site }, at);
  return async () => {
    await release();
    if (!below) return;
    game.night.lanternOn = false;
    await upAgain(game);
  };
};

/** Where you land below (Recycle Bin comes to you wherever you are at 21:00; the landing is the tunnel's mouth). */
const LANDING = (): Spot => burrowStart();
/** At the console, as Swap's take-over is asked there. */
const AT_CONSOLE = (): Spot => ({ ...CONSOLE_SPOT });
/** At your own bed, as Stand-In's sleep is asked there. */
const AT_BED = (): Spot => bedsOf([]).find((b) => b.owner === 'you')!.spot;

/** Sunset is watched from a wall's top: the site raised to it. */
const ON_TOP = (game: Game): SceneSite => ({ site: { x: game.player.x, z: game.player.z, yaw: -Math.PI / 2, y: CONFIG.WALL_H } });

export function endViews(): Record<EndView, View> {
  return {
    'end-nowall': film('nowall', 3, DUSK),
    'end-nowall-rise': film('nowall', 7.5, DUSK),
    'end-sunset': async (game) => film('sunset', 6, DUSK, ON_TOP(game))(game),
    'end-crash': film('crash', 4.5, DAY),
    'end-write': film('write', 3, DAY),
    'end-write-back': film('write', 12.8, DAY),
    'end-swap': film('swap', 5, NIGHT, undefined, AT_CONSOLE),
    'end-double-board': film('double', 2, NIGHT, undefined, AT_BED),
    'end-double-room': film('double', 8.5, NIGHT, undefined, AT_BED),
    'end-double-bed': film('double', 12, NIGHT, undefined, AT_BED),
    // As a normal run reaches it: caught above (your own Husk, NPC_10's touch), the cut down to NPC_10's bed (beta 15c).
    'end-double-caught': film('double', 12, NIGHT),
    'end-bin': film('bin', 8, NIGHT, undefined, LANDING),
    'end-out': film('out', 10, NIGHT, greySite('out')),
    'end-stay': film('stay', 12, NIGHT, greySite('stay')),
    'end-first': film('first', 6, NIGHT, greySite('first')),
    'end-white': film('white', 4, DAY),
  };
}
