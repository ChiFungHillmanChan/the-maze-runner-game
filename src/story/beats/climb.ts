import { isAlive } from '../../people/lives';
import { hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { FOOT, TOP, aimAt, climbDown, fumble, kitWatch, reachUp, routeFoot, routeMarks, startClimb, stepClimb, type Climb } from '../climbRoute';
import { GARDEN_SPOT } from '../deep';
import { SITE_REACH, climbSite } from '../deepSites';
import { F, remembers } from '../ids';

// Kit's route up the north wall (stage 10, ending 14): once Kit remembers, she has chalked a way up beside the north
// gate. One toast names it, and from then on it can be climbed by day. The climb is yours (spec 10.3: "The climb itself
// is a short playable route that Kit shows you, at one fixed place on a wall."): the Use at her spot is the first reach,
// and from then on you look at the next chalk mark and reach for it, with Kit calling the route from the foot
// (story/climbRoute holds its marks, its look and its grip). Only the next mark is ever offered, and it is the lit one
// (NG-1); a Use on a wrong mark moves you nowhere and costs a little grip. A grip run out is a fall to the foot, and
// dusk brings you down; nobody dies on the wall and nothing of it is saved. The reach that gains the rim is the ending. From the top the maze has the shape of a garden: the movie's top view is a
// drawn prop off the grid (GARDEN_SPOT), never the live maze, and the eye on the wall never tops the rim.
// A step makes nothing (NG-5), on the wall or at its foot: what the beat offers, stages and shows is made once and
// kept, and the grip's meter is one object written to. Only what happens once makes anything: a line of Kit's, a cue
// (whose spot is its own, a new one: what a cue hands on is the game's to keep).

export const CLIMB = { prompt: "Climb Kit's route", verb: 'Climb' } as const;
export const REACH_FOR = { prompt: 'Reach for the mark', verb: 'Reach' } as const;
export const CLIMB_DOWN = { prompt: 'Climb down', verb: 'Down' } as const;
export const KIT_CHALK = 'Kit has chalked a way up the north wall, beside the gate.';
/** Kit's calls from the foot: the start, a ledge gained, a Use on a wrong mark, a fall, and dusk. */
export const KIT_START = 'Look at the next mark up, then reach for it. Rest where the stone juts out.';
export const KIT_LEDGE = 'Good. Shake your arms out before you go on.';
export const KIT_SLIP = 'Not that one. The next mark up.';
export const KIT_FALL = 'You hung on too long. Get your breath, then try again.';
export const KIT_DUSK = "Light's going. Down you come.";
/** The HUD meter's label on the wall. */
export const GRIP = 'Grip';
/** Seconds the route is shut after a fall, while you get your breath. */
export const WINDED = 20;

/** Over a talk (0) and a keepsake's take beside it. */
const PRIORITY = 2;
/** On the wall the route's use is on your own perch, over every other use there is. */
const ON_WALL = { reach: 0.5, priority: 9 } as const;

const NO_RULES: Partial<StoryRules> = Object.freeze({});
const NO_HUD: Partial<StoryHud> = Object.freeze({});
const NO_USES: readonly StoryUse[] = Object.freeze([]);
const NO_STAGE: readonly StageCall[] = Object.freeze([]);
const NO_PROPS: readonly PropView[] = Object.freeze([]);

/**
 * The uses the route offers, each made once (NG-5): its start at Kit's spot, and on the wall the reach and the way
 * down, on your own perch (when one is offered you hang still, on the route's line: Kit's spot on the plan).
 */
let offers: { readonly start: readonly StoryUse[]; readonly reach: readonly StoryUse[]; readonly down: readonly StoryUse[] } | null = null;
function offer(): NonNullable<typeof offers> {
  if (!offers) {
    const { x, z } = routeFoot();
    const one = (use: StoryUse): readonly StoryUse[] => Object.freeze([Object.freeze(use)]);
    offers = {
      start: one({ use: 'climbWall', x, z, reach: SITE_REACH, priority: PRIORITY, ...CLIMB }),
      reach: one({ use: 'wallReach', x, z, ...ON_WALL, ...REACH_FOR }),
      down: one({ use: 'wallDown', x, z, ...ON_WALL, ...CLIMB_DOWN }),
    };
  }
  return offers;
}

/** Kit stood at the foot to watch, while she lives: one call, kept. */
let watching: readonly StageCall[] | null = null;
const kitWatches = (): readonly StageCall[] =>
  (watching ??= Object.freeze([Object.freeze({ id: 'kit', role: Object.freeze({ kind: 'hold', spot: kitWatch(), motion: 'idle' }) } as const)]));

const startsClimb = (i: StoryInput): boolean => i.kind === 'use' && i.use === 'climbWall';

const chalked = (c: StoryCtx): boolean => remembers(c.people.story.flags, 'kit');
/** The route is offered: Kit remembers, it is day, and nobody is talking. */
const open = (c: StoryCtx): boolean => chalked(c) && c.tp.phase === 'day' && c.talking === null;
/** A line of Kit's: hers while she lives; with her gone it is nobody's. */
const say = (c: StoryCtx, text: string): StoryCue => ({ kind: 'say', who: isAlive(c.people, 'kit') ? 'kit' : null, text });

export function climbBeat(): Beat {
  /** The climb under way, or null on the ground. The run's own memory: no save holds it, so a reload is the ground. */
  let climb: Climb | null = null;
  /** What the game holds the player to while `climb` is: the perch is the climb's own, written in place. */
  let onWall: Partial<StoryRules> = NO_RULES;
  /** The rim is gained and the ending cued: held there until the ending takes the run. */
  let topped = false;
  /** Seconds of breath still owed after a fall: the route is shut until they are up. */
  let winded = 0;
  /** The route's prop by the mark lit (0: none, off the wall), each made once, the first time it is shown. */
  const chalk: (readonly PropView[] | undefined)[] = [];
  /** The grip on the HUD: this beat's one meter, its value written each step on the wall (the HUD compares values). */
  const grip = { label: GRIP, value: 1 };
  const gripHud: Partial<StoryHud> = { meter: grip };

  const off = (): void => {
    climb = null;
    onWall = NO_RULES;
  };
  /**
   * Put at the foot under a cut, with Kit's word for why: a fall, or dusk. The perch is gone in this same step, so the
   * black is up at once: the eye's drop of up to 28 m is never on show. And you land looking level, not up the wall
   * as you hung (NG-3).
   */
  const putDown = (c: StoryCtx, out: StoryCue[], text: string): void => {
    out.push({ kind: 'cut', atOnce: true }, { kind: 'place', spot: climbSite(), level: true }, say(c, text));
    off();
  };

  /** What the look is on from where `cl` hangs: a thumb's look gets the wider aim for the next mark. */
  const aimOf = (c: StoryCtx, cl: Climb): ReturnType<typeof aimAt> => aimAt(cl.at, c.player.yaw, c.player.pitch ?? 0, c.player.coarse === true);

  /**
   * A step on the wall. It does not ask where the player stands (NG-4): Game holds them on the perch from the rules of
   * the step before, ahead of every story step (Game.update's holdOnWall), so anything else that places them is undone
   * a step later and the beat would only ever see them on the perch. The perch wins: the climb ends by the grip, by
   * dusk, by its own way down or at the rim, and by nothing else.
   */
  const climbOn = (c: StoryCtx, cl: Climb, inputs: Parameters<Beat['step']>[1], out: StoryCue[]): void => {
    // Come down to the ground at the last step: the foot's perch was held that one step, so you stand on Kit's spot.
    if (cl.at === FOOT && cl.left === 0) return off();
    if (topped) return;
    if (c.tp.phase !== 'day') return putDown(c, out, KIT_DUSK);
    for (let k = 0; k < inputs.length; k++) {
      const i = inputs[k];
      if (i.kind !== 'use') continue;
      if (i.use === 'wallReach') reachUp(cl);
      else if (i.use === 'wallDown') climbDown(cl);
      // A Use with nothing offered (NG-1): on a wrong mark it is a fumble, which Kit calls; on no mark it is nothing.
      else if (i.use === 'wallStray' && aimOf(c, cl) === 'stray' && fumble(cl)) out.push(say(c, KIT_SLIP));
    }
    const e = stepClimb(cl, c.dt);
    if (e === 'ledge') out.push(say(c, KIT_LEDGE));
    else if (e === 'fell') {
      winded = WINDED;
      putDown(c, out, KIT_FALL);
    } else if (e === 'top') {
      topped = true;
      out.push({ kind: 'ending', n: 14, site: { site: climbSite(), garden: GARDEN_SPOT } });
    }
  };

  return {
    id: 'deep.climb',
    step(c, inputs, out) {
      if (!chalked(c)) return;
      if (!hasFlag(c.people, F.kitChalk)) {
        setFlag(c.people, F.kitChalk, c.tp.day);
        out.push({ kind: 'toast', text: KIT_CHALK });
      }
      if (climb) return climbOn(c, climb, inputs, out);
      const owed = winded > 0;
      winded = Math.max(0, winded - c.dt);
      if (owed || !open(c) || !inputs.some(startsClimb)) return;
      const at = routeFoot();
      if (Math.hypot(c.player.x - at.x, c.player.z - at.z) > SITE_REACH) return;
      climb = startClimb(c.player);
      onWall = { pace: 0, sprint: false, sleep: false, perch: climb.perch };
      out.push(say(c, KIT_START));
    },
    uses(c): readonly StoryUse[] {
      if (climb) {
        if (topped || climb.left > 0 || climb.at === FOOT) return NO_USES;
        // Only the next mark and the way down are ever offered (NG-1): a wrong mark under the look lights nothing.
        const aim = aimOf(c, climb);
        return aim === 'reach' ? offer().reach : aim === 'down' ? offer().down : NO_USES;
      }
      return winded > 0 || !open(c) ? NO_USES : offer().start;
    },
    rules: () => onWall,
    hud() {
      if (!climb || topped) return NO_HUD;
      grip.value = climb.grip;
      return gripHud;
    },
    stage: (c) => (climb && isAlive(c.people, 'kit') ? kitWatches() : NO_STAGE),
    // Her chalk on the wall (render/deepProps' route): the marks and the two ledges, from the step she remembers. On
    // the wall the mark to reach for next is the lit one (NG-1), from the start of the reach before it.
    props(c): readonly PropView[] {
      if (!hasFlag(c.people, F.kitChalk)) return NO_PROPS;
      const next = climb && !topped && climb.at >= 0 && climb.at < TOP ? climb.at + 1 : 0;
      return (chalk[next] ??= [{ id: 'route', state: next === 0 ? 'chalked' : `next${next}`, x: routeFoot().x, z: routeMarks()[0].z, yaw: 0 }]);
    },
  };
}
