import { CONFIG } from '../../config';
import { DIRS, SIDE_UNIT, WALL_FACE, anchorOf, canPass, cellCenter } from '../../core/grid';
import { segmentClear } from '../../core/los';
import { coreDoorSide } from '../../core/sealed';
import { hasFlag, setFlag, type Stores } from '../../people/state';
import { completeMission, missionStatus } from '../missions';
import type { Spot } from '../../people/places';
import type { Beat, HuskView, StoryCtx, StoryCue, StoryTarget, StoryUse } from '../beat';
import { F } from '../ids';
import { personTarget, targetSlot } from '../targets';

// The fire beat (C19-C21, re-cut by stage 6): Ewan makes a firebrand from the stores, and the brand drives Husks back.
// What it burns is the root walls' (beats/roots). The trap, the lure and the Husk's core are gone from play; socketSite
// and trapSpot stay, for the root wall over the sealed door and for the dev shots. The beat reads the story's items and
// speaks through uses and cues: the game acts on them.

const FIRE = CONFIG.FIRE;
/** The swing's use priority: above the story's other uses at the same spot (C21). */
const SWING_PRIORITY = 3;
/**
 * How far off the look a Husk can be and still be driven back: a mirror of REPEL_HALF_ARC (60 degrees) in game/nightFlow,
 * which pure code cannot import. A swing is offered only for a Husk the game's repel will move.
 */
const REPEL_HALF_ARC = Math.PI / 3;
/** The mode of a Husk already driven back (core/husk's 'flee'): another swing at it is wasted. */
const FLEEING: string = 'flee';

/** Whether the stores hold what one brand costs. */
export const canMakeBrand = (stores: Pick<Stores, 'resin' | 'logs'>): boolean => stores.resin >= FIRE.resin && stores.logs >= FIRE.logs;

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The use point on the core door's outside cell (`at`, with `spot` facing the door: where its scene is filmed from), and
 * the door's wall face, facing out (`wall`): the root wall over the sealed door stands there (story/rootWalls).
 */
export function socketSite(world: StoryCtx['world']): { at: { x: number; z: number }; spot: Spot; wall: Spot } {
  const { sealed } = world.base;
  const side = coreDoorSide(sealed);
  const [ux, uz] = SIDE_UNIT[side];
  const mid = cellCenter(sealed.outside);
  const at = anchorOf(sealed.outside, side);
  return {
    at,
    spot: { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) },
    wall: { x: mid.x + ux * WALL_FACE, z: mid.z + uz * WALL_FACE, yaw: Math.atan2(-ux, -uz) },
  };
}

/**
 * The trap's centre, facing out of the dead end through its one open side (a scene filmed from there looks along the way out).
 * dev/shots places its burn's trap by it too (burnEnd), so the shots and the bench film the trap where the story stands it.
 */
export function trapSpot(walls: StoryCtx['walls'], cell: number): Spot {
  const at = cellCenter(cell);
  const open = DIRS.find((d) => canPass(walls, cell, d));
  const [ux, uz] = open ? SIDE_UNIT[open] : [0, -1];
  return { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) };
}

/**
 * The nearest Husk within a swing's reach, inside the repel's 60 degree half arc of the player's look (or on top of the
 * player), not already fleeing, on a clear line; or null. The player's forward is (sin yaw, -cos yaw).
 */
function swingTarget(c: StoryCtx): HuskView | null {
  if (c.story.items.swings < 1) return null;
  const fx = Math.sin(c.player.yaw), fz = -Math.cos(c.player.yaw);
  let best: HuskView | null = null, bestD = Infinity;
  for (const h of c.husks) {
    const d = dist(c.player, h);
    if (d > FIRE.swingReach || d >= bestD) continue;
    if (h.mode === FLEEING) continue;
    if (d > 1e-6 && ((h.x - c.player.x) * fx + (h.z - c.player.z) * fz) / d < Math.cos(REPEL_HALF_ARC)) continue;
    if (!segmentClear(c.walls, c.player.x, c.player.z, h.x, h.z)) continue;
    best = h;
    bestD = d;
  }
  return best;
}

/** What is in hand, as the HUD's items line: "Firebrand 6", or null with no swings. */
function itemsLine(c: StoryCtx): string | null {
  const { swings } = c.story.items;
  return swings > 0 ? `Firebrand ${swings}` : null;
}

/** For the guide: Ewan, to ask for a brand, while getting ready is open. Null otherwise. */
function fireTarget(c: StoryCtx, ewan: StoryTarget): StoryTarget | null {
  return missionStatus('ready', c.people.story.flags, c.tp.day) === 'open' ? personTarget(c, 'ewan', ewan) : null;
}

export function makeFireBeats(): Beat[] {
  const ewan = targetSlot('ready');
  // The seconds to the next swing. It is not kept in a save; a swing is over before a save is made.
  let swingIn = 0;

  const makeBrand = (c: StoryCtx, out: StoryCue[]): void => {
    if (!canMakeBrand(c.people.stores)) return;
    c.people.stores.resin -= FIRE.resin;
    c.people.stores.logs -= FIRE.logs;
    c.story.items.swings += FIRE.brandSwings;
    setFlag(c.people, F.built, c.tp.day);
    out.push({ kind: 'toast', text: `You have a firebrand with ${FIRE.brandSwings} swings.` });
  };

  const useSwing = (c: StoryCtx, out: StoryCue[]): void => {
    if (swingIn > 0 || swingTarget(c) === null) return;
    c.story.items.swings -= 1;
    swingIn = FIRE.swingCooldown;
    out.push({ kind: 'repel', x: c.player.x, z: c.player.z, yaw: c.player.yaw, reach: FIRE.repelReach, seconds: FIRE.repelSeconds });
    out.push({ kind: 'sound', id: 'swing', at: { x: c.player.x, z: c.player.z } });
  };

  const beat: Beat = {
    id: 'fire',

    step(c, inputs, out) {
      swingIn = Math.max(0, swingIn - c.dt);
      const day = c.tp.day;
      for (const input of inputs) {
        if (input.kind === 'signal') {
          if (input.signal === 'makeBrand' && input.npc === 'ewan') makeBrand(c, out);
        } else if (input.kind === 'use' && input.use === 'swing') {
          useSwing(c, out);
        }
      }

      if (hasFlag(c.people, F.built)) completeMission(c.people, 'ready', day);

      // The exit door answers to the one who has burnt the root wall and opened the way.
      if (c.player.cell === c.world.exit.cell) completeMission(c.people, 'exit', day);
    },

    uses(c): readonly StoryUse[] {
      const target = swingIn > 0 ? null : swingTarget(c);
      if (!target) return [];
      return [{ use: 'swing', x: target.x, z: target.z, reach: FIRE.swingReach, priority: SWING_PRIORITY, prompt: 'Swing the firebrand', verb: 'swing' }];
    },

    hud(c) {
      return { items: itemsLine(c), target: fireTarget(c, ewan) };
    },
  };
  return [beat];
}
