import { BASE_PROPS, BEDROLL_ANCHOR, ROOM_WAKE, doorStep, toWorld } from '../core/baseLayout';
import type { NpcId } from '../people/cast';
import { OWN_HUSK } from '../people/husks';
import type { Spot } from '../people/places';
import type { SceneSite } from './beat';
import { burrowStart } from './burrow';
import { bedsOf } from './cutBeds';

// Where the endings' scenes are filmed, under any ending's own site (beta stage 11; the Stay and Dev endings' own
// sites are story/endingSites, laid over these): the anchors their scenes (scenes/endingsA) are
// measured from, laid under whatever site the ending's own cue names (story/movies movieSite). From the run: where you
// stand (raised on a top: Sunset's), the `// TODO` door and the grass beyond it, who is in the base. Fixed: the fire,
// the duty board, your bed in the room, NPC_10's bed in `_cut/`. Pure.

/** What the run says of where the ending is reached. */
export interface EndSiteCtx {
  /** You, where you stand. */
  player: Spot;
  /** How high you stand: up on a top, its height (0 on the ground). */
  lift: number;
  /** The `// TODO` exit's door and the grass beyond it (story/exitStand exitSites), when the world has one. */
  exit: SceneSite | null;
  /** Who is in the base now: they sit at breakfast round the fire. */
  people: readonly NpcId[];
}

const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(to.x - from.x, -(to.z - from.z)) + 0;
const baseProp = (id: string) => {
  const p = BASE_PROPS.find((q) => q.id === id);
  if (!p) throw new Error(`the base has no ${id}`);
  return p;
};

/** The fire's middle, facing -z: breakfast sits round it. */
export const FIRE_SPOT: Readonly<Spot> = Object.freeze({ ...toWorld(baseProp('campfire'), 0, 0), yaw: 0 });

/** Where you stand to read the duty board, facing it. */
export const BOARD_SPOT: Readonly<Spot> = (() => {
  const p = baseProp('dutyBoard'), step = doorStep(p), mid = toWorld(p, 0, 0);
  return Object.freeze({ ...step, yaw: yawToward(step, mid) });
})();

/** Your bed in the room: the bedroll's pillow end, facing the way you wake (the room's door). */
export const ROOM_BED: Readonly<Spot> = Object.freeze({ x: BEDROLL_ANCHOR.x, z: BEDROLL_ANCHOR.z, yaw: yawToward(BEDROLL_ANCHOR, ROOM_WAKE) });

/** NPC_10's bed in `_cut/` (story/cutBeds): Stand-In wakes you in it. */
export const CUT_BED: Readonly<Spot> = Object.freeze({ ...bedsOf([])[OWN_HUSK]!.spot });

/** At most this many sit at breakfast. */
const CROWD_MAX = 10;

/** White's other take: reached by "Let me go" on night 6 (stage 12), its scene is `end.white.go` (movies movieTake). */
export const LET_GO: SceneSite = Object.freeze({ take: 'go' as const });

/**
 * The anchors an ending's scene may use: `site` you (raised `lift`), `campfire`, `board`, `room`, `bed` and `burrow`
 * (the fixed places above, and the cave's), `exit` and `beyond` (the `// TODO` door), and the crowd of who is in the base. Every scene takes the
 * ones it needs; a site its cue names wins (the grey zone's, story/grey greySite).
 */
export function endingAnchors(c: EndSiteCtx): SceneSite {
  return {
    site: { x: c.player.x, z: c.player.z, yaw: c.player.yaw, y: c.lift },
    campfire: { ...FIRE_SPOT },
    board: { ...BOARD_SPOT },
    room: { ...ROOM_BED },
    bed: { ...CUT_BED },
    burrow: burrowStart(), // the cave's own place (its `burrow` prop's home), for Stand-In's cut to NPC_10's bed (beta 15c)
    ...(c.exit ?? {}),
    crowd: c.people.slice(0, CROWD_MAX),
  };
}
