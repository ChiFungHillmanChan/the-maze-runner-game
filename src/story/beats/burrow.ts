import { hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, Pt, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { endingOpen, hasEnding } from '../book';
import {
  BURROW_ORIGIN, OIL_SECONDS, STIR, burrowStart, heartSpot, isBelow, mouthAt, oilStep, sleeperSpots, stirStep, upSpot, woken,
} from '../burrow';
import type { DeepState } from '../deep';
import type { GunLine } from '../gunLine';
import { F, remembers } from '../ids';
import { propYawFromScene } from '../scene';

// Below the roots (stage 10, spec 5.5 and 5.7): the ways down and up, the sleepers, the oil and the heart.
// - Above: with 13 in the book you can go down after a Husk that sank (DeepState.sunk, the home beat's), or at the
//   mouth by the sealed zone once Pell remembers (her map) or ending 20 is open (Hollis knows the way).
// - Below: the night is held and sleep refused, so nothing is saved. The lantern burns its oil and may not be lit once
//   it is dry. Each sleeper stirs while you are within its reach, and one that wakes is ending 10.
// - The heart: on the stolen-gun line's flight with a bullet left it can be shot (ending 7). With Hollis with you, no
//   gun line live and every other ending in the book, he can touch its light (ending 20), which fires nothing.
// `gun` is the stolen-gun line as it stands (GunLineBeat.line), or null before the gun is taken. The beat's state lives
// only here. Pure.

export const GO_DOWN_AFTER = { prompt: 'Go down after it', verb: 'Go down' } as const;
export const GO_DOWN_ROOTS = { prompt: 'Go down into the roots', verb: 'Go down' } as const;
export const CLIMB_UP = { prompt: 'Climb back up', verb: 'Climb' } as const;
export const SHOOT_HEART = { prompt: 'Shoot the first root', verb: 'Fire' } as const;
export const TOUCH_HEART = { prompt: 'Let Hollis touch the light', verb: 'Give' } as const;
export const PELL_WAY = "Pell's map has a way down into the roots, by the sealed zone.";
export const OIL_OUT = 'The lantern is dry.';
export const DOWN_REACH = 1.6;
export const HEART_REACH = 2.2;

/** How near a sunk Husk's hole you go down after it, and a sleeper's stir from which it is drawn stirring. */
const SUNK_REACH = 2;
const STIRRING_FROM = 0.5;
const WAY_PRIORITY = 2;
const NEAR_PRIORITY = 3;

const NO_RULES: Partial<StoryRules> = Object.freeze({});
const NO_HUD: Partial<StoryHud> = Object.freeze({});
const NONE: readonly never[] = Object.freeze([]);

/**
 * Where the beat stands: above; below; below with a sleeper woken (ending 10 cued); or below with the heart shot or
 * given back (ending 7 or 20 cued). The last two step nothing more, but the cave stays held and drawn while you are in it.
 */
type Phase = 'above' | 'below' | 'woken' | 'ended';

const within = (p: Pt, u: StoryUse): boolean => Math.hypot(p.x - u.x, p.z - u.z) <= u.reach;

/** The way down from the mouth: 13 in the book, and Pell's map or Hollis's memory (ending 20 open). */
export function mouthOpen(c: Pick<StoryCtx, 'book' | 'people'>): boolean {
  const book = c.book ?? {};
  return hasEnding(book, 13) && (remembers(c.people.story.flags, 'pell') || endingOpen(book, 20));
}

export function burrowBeat(deep: DeepState, gun: () => GunLine | null): Beat {
  let phase: Phase = 'above';
  let oil = OIL_SECONDS;
  let stir: number[] = sleeperSpots().map(() => 0);

  /** The ways down: after a Husk that sank, and at the mouth. Neither in a talk or while hidden. */
  function usesAbove(c: StoryCtx): readonly StoryUse[] {
    if (c.talking !== null || c.player.hidden) return NONE;
    const out: StoryUse[] = [];
    if (deep.sunk) out.push({ use: 'goDown', x: deep.sunk.x, z: deep.sunk.z, reach: SUNK_REACH, priority: NEAR_PRIORITY, ...GO_DOWN_AFTER });
    if (mouthOpen(c)) {
      const mouth = mouthAt(c.world);
      out.push({ use: 'goDown', x: mouth.x, z: mouth.z, reach: DOWN_REACH, priority: WAY_PRIORITY, ...GO_DOWN_ROOTS });
    }
    return out;
  }

  /** The way up, and what the heart offers: the shot on the gun line's flight, else Hollis's hand with no gun line live. */
  function usesBelow(c: StoryCtx): readonly StoryUse[] {
    const up = upSpot(), heart = heartSpot();
    const out: StoryUse[] = [{ use: 'climbUp', x: up.x, z: up.z, reach: DOWN_REACH, priority: WAY_PRIORITY, ...CLIMB_UP }];
    const g = gun();
    if (g?.phase === 'flight') {
      if (g.bullets > 0) out.push({ use: 'shootHeart', x: heart.x, z: heart.z, reach: HEART_REACH, priority: NEAR_PRIORITY, ...SHOOT_HEART });
    } else if (deep.withHollis && endingOpen(c.book ?? {}, 20) && (g === null || g.phase === 'done')) {
      out.push({ use: 'touchHeart', x: heart.x, z: heart.z, reach: HEART_REACH, priority: NEAR_PRIORITY, ...TOUCH_HEART });
    }
    return out;
  }

  function stepAbove(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    if (!hasFlag(c.people, F.pellWay) && remembers(c.people.story.flags, 'pell') && hasEnding(c.book ?? {}, 13)) {
      setFlag(c.people, F.pellWay, c.tp.day);
      out.push({ kind: 'toast', text: PELL_WAY });
    }
    if (!inputs.some((i) => i.kind === 'use' && i.use === 'goDown')) return;
    if (!usesAbove(c).some((u) => within(c.player, u))) return;
    out.push({ kind: 'place', spot: burrowStart() });
    oil = OIL_SECONDS;
    stir = stir.map(() => 0);
    phase = 'below';
    deep.sunk = null;
  }

  function stepBelow(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    for (const input of inputs) {
      if (input.kind !== 'use') continue;
      if (!usesBelow(c).some((u) => u.use === input.use && within(c.player, u))) continue;
      if (input.use === 'climbUp') {
        out.push({ kind: 'place', spot: mouthAt(c.world) });
        phase = 'above';
        return;
      }
      // The heart: the shot is a sound and the ending (7); given back, nothing is fired (20).
      if (input.use === 'shootHeart') out.push({ kind: 'sound', id: 'shot', at: heartSpot() });
      out.push({ kind: 'ending', n: input.use === 'shootHeart' ? 7 : 20, site: { heart: heartSpot(), burrow: burrowStart() } });
      phase = 'ended';
      return;
    }
    const lit = c.player.lantern === true;
    const had = oil;
    oil = oilStep(oil, lit, c.dt);
    if (had > 0 && oil <= 0) out.push({ kind: 'toast', text: OIL_OUT });
    stir = stirStep(stir, { ...c.player, lantern: lit }, c.dt);
    const k = woken(stir);
    if (k < 0) return;
    out.push({ kind: 'ending', n: 10, site: { site: { ...sleeperSpots()[k] } } });
    phase = 'woken';
  }

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    deep.below = isBelow(c.player.x, c.player.z);
    // Out of the burrow by other means (a reload, a scene's hand-back): above again, with nothing held or drawn.
    if (phase !== 'above' && !deep.below) phase = 'above';
    if (phase === 'above') stepAbove(c, inputs, out);
    else if (phase === 'below') stepBelow(c, inputs, out);
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    return phase === 'above' ? usesAbove(c) : phase === 'below' ? usesBelow(c) : NONE;
  }

  /** Below, the night is held and nothing is saved; the lantern may be lit at any hour, while there is oil. */
  function rules(): Partial<StoryRules> {
    return phase === 'above' ? NO_RULES : { holdNight: true, sleep: false, lantern: oil > 0 };
  }

  /** The most stirred sleeper while any is stirring, else the oil left. */
  function hud(): Partial<StoryHud> {
    if (phase !== 'below') return NO_HUD;
    const top = Math.max(...stir);
    const meter = top > 0 ? { label: 'Stirring', value: top / STIR.wake } : { label: 'Oil', value: oil / OIL_SECONDS };
    return { objective: null, meter, items: null };
  }

  /** The cave, its sleepers and the heart: only while you are below (Review Focus 3). */
  function props(): readonly PropView[] {
    if (phase === 'above') return NONE;
    const heart = heartSpot();
    return [
      { id: 'burrow', state: 'on', x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z, yaw: 0 },
      ...sleeperSpots().map((s, k): PropView => ({
        id: 'sleeper', key: `s${k}`, state: stir[k] >= STIRRING_FROM ? 'stirring' : 'asleep', x: s.x, z: s.z, yaw: propYawFromScene(s.yaw),
      })),
      { id: 'heart', state: 'alive', x: heart.x, z: heart.z, yaw: propYawFromScene(heart.yaw) },
    ];
  }

  return { id: 'deep.burrow', step, uses, rules, hud, props };
}
