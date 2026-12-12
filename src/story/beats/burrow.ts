import { learnedFlag } from '../huskNames';
import { hasFlag, setFlag } from '../../people/state';
import type { HuskOwner } from '../../people/husks';
import type { Beat, PropView, Pt, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { BURROW_ORIGIN, OIL_SECONDS, STIR, isBelow, mouthAt, oilStep, upSpot } from '../burrow';
import {
  BEDSIDE, BED_NIGHT, CONSOLE_SPOT, JUNO_CROUCH, MACHINE_REACH, PLATE_REACH, SIGN_SPOT, TERMINAL_SPOT, WREN_HUSH, BOTTOM, bedNear,
  bedPlate, bedsOf, crouchLine, inBed, sleepLine, stirBeds, type Bed,
} from '../cutBeds';
import type { DeepState } from '../deep';
import { LIFT_OUT, lidShut, type LiftRun } from '../lift';
import { lastMode } from '../lastNights';
import { propYawFromScene } from '../scene';
import { LIFT_TOAST, LIFT_UI, type LiftPromptId } from '../script/s18lift';
import { NAME_LOOK, NAME_LOOK_VERB } from '../script/s10';
import { takeOverOffered } from '../terminal';

// `_cut/` (beta spec §8.4–§8.6, §10.3, §10.4, §12.2): the build's burrow, under the lift. The way in is the lift's bottom
// (beats/lift); the old ways down (after a Husk that sank, Pell's mouth) are gone. Below:
// - Time runs: by day the Husks sleep in their beds and talk in their sleep, by night the beds are empty (all of night 7
//   they stay), and the lantern burns its oil. Sleep is refused. A sleeper you stir awake is a catch (a rollback); one
//   crouched beside and still never stirs it.
// - The plates, read by a bed (the game's plate card, through LiftRun.plate); the sleep talk said once a visit; Juno's
//   rest after ten seconds crouched at her side, and Wren's name in the quiet (two names learned, §8.5); Ewan's bedpost.
// - The call at a bedside (HuskSystem's ring, LiftRun.bedside / calls): right, it wakes calmly and follows you; wrong,
//   it wakes, a catch. Followers ride up with you (beats/lift's rescue); any other way out, they go back to bed.
// - The branch's way up to the sealed zone's door, and the shaft's climb (P15's lid may hold it).
// - The heart room's terminal and console (§10.3, §10.4): a `typed` input writes the character, a `takeOver` is Swap.
// - Endings: Stand-In for lying down in NPC_10's empty bed at night (§12.2), Recycle Bin for being here at 21:00 on night 7.
// `deep.below` stays the game's word that the player is below. Pure.

export const CLIMB_UP = { prompt: 'Climb back up', verb: 'Climb' } as const;
export const OIL_OUT = 'The lantern is dry.';
export const DOWN_REACH = 1.6;
/** A sleeper's stir from which it is drawn stirring. */
const STIRRING_FROM = 0.5;
const WAY_PRIORITY = 2;
const NEAR_PRIORITY = 3;
/** Metres a second you may move and still count as still (a crouch's settle, a look round). */
const STILL_SPEED = 0.25;
/** Followers walk behind you at this pace, this far apart. */
const FOLLOW_PACE = 3.2;
const FOLLOW_GAP = 1.4;
/** Ewan's bedpost reads from this near his bed. */
const POST_REACH = 1.6;

const NONE: readonly never[] = Object.freeze([]);
const NO_HUD: Partial<StoryHud> = Object.freeze({});

type Phase = 'above' | 'below' | 'woken';

const use = (id: LiftPromptId, kind: StoryUse['use'], at: Pt, reach: number, priority = NEAR_PRIORITY): StoryUse => ({
  use: kind, x: at.x, z: at.z, reach, priority, prompt: LIFT_UI[id].prompt, verb: LIFT_UI[id].verb,
});
const within = (p: Pt, u: StoryUse): boolean => Math.hypot(p.x - u.x, p.z - u.z) <= u.reach;

export function burrowBeat(deep: DeepState, run: LiftRun): Beat {
  let phase: Phase = 'above';
  let oil = OIL_SECONDS;
  let stir: number[] = [];
  /** Where you were a step ago (for `still`), and seconds crouched still at the bedside you are at. */
  let lastAt: Pt | null = null;
  let crouchFor = 0;
  let crouchBed: HuskOwner | null = null;
  /** The bed whose sleep talk was said this visit to it (cleared as you leave its reach). */
  let heard: HuskOwner | null = null;
  /** The days the console was logged by day, and night 7's Recycle Bin, once. */
  let consoleDay = -1;
  let binDone = false;

  const bedsNow = (c: StoryCtx): readonly Bed[] => bedsOf(c.story.husks.extra);
  /** Whether each bed has its sleeper in it now: in bed by the hour, and not following you. */
  const slept = (c: StoryCtx, beds: readonly Bed[]): boolean[] =>
    beds.map((b) => !run.followers.includes(b.owner) && inBed(b, c.people.story.flags, c.tp));

  /** Down: the oil filled, the stir cleared, and `cutdown` logged (+2 Humanity the first time, §6). */
  function enter(out: StoryCue[]): void {
    phase = 'below';
    run.wrongCall = false;
    oil = OIL_SECONDS;
    stir = [];
    heard = null;
    crouchFor = 0;
    out.push({ kind: 'log', log: 'cutdown' });
  }

  /** Out by any way but the lift with them: the followers go back to bed. */
  function leave(): void {
    phase = 'above';
    run.plate = null;
    run.bedside = null;
    run.calls.length = 0;
    if (run.riding !== 'up') {
      run.followers = [];
      run.trail.clear();
    }
  }

  function usesBelow(c: StoryCtx): StoryUse[] {
    const up = upSpot(), out: StoryUse[] = [{ use: 'climbUp', x: up.x, z: up.z, reach: DOWN_REACH, priority: WAY_PRIORITY, ...CLIMB_UP }];
    out.push(use('shaft', 'shaftClimb', BOTTOM, DOWN_REACH, WAY_PRIORITY - 1));
    out.push(use('terminal', 'terminal', TERMINAL_SPOT, MACHINE_REACH), use('console', 'console', CONSOLE_SPOT, MACHINE_REACH));
    const beds = bedsNow(c), flags = c.people.story.flags;
    const own = beds.find((b) => b.owner === 'you')!;
    if (c.tp.phase === 'night' && !inBed(own, flags, c.tp)) out.push(use('sleep', 'bedSleep', own.spot, DOWN_REACH));
    const ewan = beds.find((b) => b.owner === 'ewan')!;
    if (!hasFlag(c.people, learnedFlag('ewan'))) out.push({ use: 'bedPost', x: ewan.spot.x, z: ewan.spot.z, reach: POST_REACH, priority: NEAR_PRIORITY, prompt: NAME_LOOK, verb: NAME_LOOK_VERB });
    return out;
  }

  function act(c: StoryCtx, kind: StoryUse['use'], out: StoryCue[]): void {
    switch (kind) {
      case 'climbUp':
        out.push({ kind: 'place', spot: mouthAt(c.world) });
        leave();
        return;
      case 'shaftClimb':
        if (lidShut(c.dev, c.tp)) {
          out.push({ kind: 'toast', text: LIFT_TOAST.lid });
          return;
        }
        out.push({ kind: 'place', spot: { ...LIFT_OUT } }, { kind: 'scene', id: 'liftClimb' }, { kind: 'log', log: 'shaft' });
        leave();
        return;
      case 'terminal':
        out.push({ kind: 'terminal' });
        return;
      case 'console':
        out.push({ kind: 'console' });
        return;
      case 'bedSleep':
        out.push({ kind: 'ending', id: 'double' }); // NPC_10's empty bed at night, the shirt on the pillow (§7.3, §12.2)
        return;
      case 'bedPost':
        if (!hasFlag(c.people, learnedFlag('ewan'))) out.push({ kind: 'learn', source: 'ewan.bedpost' });
        return;
      default:
        return;
    }
  }

  /**
   * The terminal wrote you (§10.3): your name and line kept, Write Yourself's door flag, and the lift sent down to wait
   * for you. Page 7 is the terminal's to print (the game holds it with the run's pages as the sheet slides out).
   */
  function written(c: StoryCtx, name: string, line: string): void {
    c.story.name = name;
    c.story.lift.background = line;
    c.story.lift.door = true;
    const m = run.motion;
    m.wait = true;
    if (m.at === 'top') {
      m.at = 'down';
      m.t = 0;
    }
  }

  /** Bedside: crouched at a sleeper's side, it is the call ring's (HuskSystem); the calls made there are heard here. */
  function bedside(c: StoryCtx, beds: readonly Bed[], sleeping: readonly boolean[], out: StoryCue[]): void {
    let at: Bed | null = null;
    if (c.player.crouched) {
      beds.forEach((b, i) => {
        if (sleeping[i] && Math.hypot(b.spot.x - c.player.x, b.spot.z - c.player.z) <= BEDSIDE) at = b;
      });
    }
    const side = at as Bed | null;
    run.bedside = side ? { husk: side.husk, owner: side.owner } : null;
    for (const call of run.calls.splice(0)) {
      if (call.right) {
        if (!run.followers.includes(call.owner)) run.followers.push(call.owner);
        const b = beds.find((x) => x.owner === call.owner);
        if (b) run.trail.set(call.owner, { x: b.spot.x, z: b.spot.z });
      } else {
        run.wrongCall = true;
        out.push({ kind: 'caught' }); // a wrong name wakes it: a catch (§7.6)
        phase = 'woken';
        return;
      }
    }
  }

  /** The plate by you, its sleep talk once a visit, and what a still crouch at Juno's or Wren's side hears (§8.5). */
  function plates(c: StoryCtx, beds: readonly Bed[], sleeping: readonly boolean[], still: boolean, out: StoryCue[]): void {
    const near = bedNear(beds, c.player.x, c.player.z, PLATE_REACH);
    if (!near) {
      run.plate = null;
      heard = null;
      crouchFor = 0;
      return;
    }
    const asleep = sleeping[beds.indexOf(near)];
    const line = asleep ? sleepLine(near.owner, c.tp.day) : null;
    run.plate = { ...bedPlate(near, c.people.story.flags), line };
    if (asleep && heard !== near.owner) {
      heard = near.owner;
      out.push({ kind: 'say', who: null, text: line! });
    }
    const quiet = asleep && c.player.crouched && still && Math.hypot(near.spot.x - c.player.x, near.spot.z - c.player.z) <= BEDSIDE;
    if (!quiet || crouchBed !== near.owner) crouchFor = 0;
    crouchBed = near.owner;
    if (!quiet) return;
    crouchFor += c.dt;
    const rest = crouchLine(near.owner);
    if (rest === null || hasFlag(c.people, learnedFlag(near.owner))) return;
    const need = near.owner === 'juno' ? JUNO_CROUCH : WREN_HUSH;
    if (crouchFor < need) return;
    out.push({ kind: 'say', who: null, text: rest }, { kind: 'learn', source: near.owner === 'juno' ? 'juno.crouch' : 'wren.crouch' });
  }

  /** The followers walk behind you, one after another. */
  function follow(c: StoryCtx): void {
    let lead: Pt = c.player;
    for (const o of run.followers) {
      const at = run.trail.get(o) ?? { x: lead.x, z: lead.z };
      const dx = lead.x - at.x, dz = lead.z - at.z, d = Math.hypot(dx, dz);
      if (d > FOLLOW_GAP) {
        const k = Math.min(d - FOLLOW_GAP, FOLLOW_PACE * c.dt) / d;
        at.x += dx * k;
        at.z += dz * k;
      }
      run.trail.set(o, at);
      lead = at;
    }
  }

  function stepBelow(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    for (const i of inputs) {
      if (i.kind === 'typed') written(c, i.name, i.line);
      else if (i.kind === 'takeOver' && takeOverOffered(c.tp, c.dev ?? { base: 0, log: [] })) out.push({ kind: 'ending', id: 'swap' });
    }
    if (run.riding === null && c.talking === null) {
      const here = usesBelow(c);
      for (const i of inputs) {
        if (i.kind !== 'use') continue;
        const u = here.find((x) => x.use === i.use);
        if (u && within(c.player, u)) act(c, i.use, out);
        if (phase !== 'below') return;
      }
    }
    // Recycle Bin (§12.2): here as night 7's 21:00 build comes, on Release's night only: no other night 7 empties `_cut/`
    // (§11.2; beta 15d).
    if (!binDone && c.tp.day === BED_NIGHT && c.tp.phase === 'night' && lastMode(c.people.story.flags) === 'release') {
      binDone = true;
      out.push({ kind: 'ending', id: 'bin' });
    }
    // The console by day (S4.0's dusk line: the dev saw it).
    if (c.tp.phase === 'day' && consoleDay !== c.tp.day && Math.hypot(CONSOLE_SPOT.x - c.player.x, CONSOLE_SPOT.z - c.player.z) <= MACHINE_REACH) {
      consoleDay = c.tp.day;
      out.push({ kind: 'log', log: 'console' });
    }
    const moved = lastAt ? Math.hypot(c.player.x - lastAt.x, c.player.z - lastAt.z) : 0;
    const still = c.dt > 0 ? moved / c.dt <= STILL_SPEED : true;
    lastAt = { x: c.player.x, z: c.player.z };
    const beds = bedsNow(c), sleeping = slept(c, beds);
    bedside(c, beds, sleeping, out);
    if (phase !== 'below') return;
    plates(c, beds, sleeping, still, out);
    follow(c);
    const lit = c.player.lantern === true, had = oil;
    oil = oilStep(oil, lit, c.dt);
    if (had > 0 && oil <= 0) out.push({ kind: 'toast', text: OIL_OUT });
    stir = stirBeds(stir, beds, sleeping, { ...c.player, lantern: lit, still }, c.dt);
    if (stir.some((v) => v >= STIR.wake)) {
      out.push({ kind: 'caught' }); // a sleeper woken is a catch: a rollback (beta spec §7.1)
      phase = 'woken';
    }
  }

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    deep.below = isBelow(c.player.x, c.player.z);
    if (phase !== 'above' && !deep.below) leave();
    if (phase === 'above' && deep.below) enter(out);
    if (phase === 'below') stepBelow(c, inputs, out);
    if (c.tp.day !== BED_NIGHT || c.tp.phase !== 'night') binDone = false;
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    return phase === 'below' && run.riding === null ? usesBelow(c) : NONE;
  }

  /** Below, sleep is refused and the lantern may be lit at any hour while there is oil; time runs (§8.4). */
  function rules(): Partial<StoryRules> {
    return phase === 'above' ? {} : { sleep: false, lantern: oil > 0 };
  }

  /** The most stirred sleeper while any stirs, else the oil left. */
  function hud(): Partial<StoryHud> {
    if (phase !== 'below') return NO_HUD;
    const top = stir.length > 0 ? Math.max(...stir) : 0;
    const meter = top > 0 ? { label: 'Stirring', value: top / STIR.wake } : { label: 'Oil', value: oil / OIL_SECONDS };
    return { objective: null, meter };
  }

  /** The cave, its beds and sleepers, the sign, the two machines and the followers: only while you are below. */
  function props(c: StoryCtx): readonly PropView[] {
    if (phase === 'above') return NONE;
    const beds = bedsNow(c), sleeping = slept(c, beds), out: PropView[] = [
      { id: 'burrow', state: 'on', x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z, yaw: 0 },
      { id: 'sign', state: 'on', x: SIGN_SPOT.x, z: SIGN_SPOT.z, yaw: propYawFromScene(SIGN_SPOT.yaw) },
      { id: 'terminal', state: 'on', x: TERMINAL_SPOT.x, z: TERMINAL_SPOT.z, yaw: propYawFromScene(TERMINAL_SPOT.yaw) },
      { id: 'console', state: 'on', x: CONSOLE_SPOT.x, z: CONSOLE_SPOT.z, yaw: propYawFromScene(CONSOLE_SPOT.yaw) },
    ];
    beds.forEach((b, i) => {
      const yaw = propYawFromScene(b.spot.yaw);
      const shirt = b.owner === 'you' && !sleeping[i];
      out.push({ id: 'bed', key: b.plate, state: shirt ? 'shirt' : 'made', x: b.spot.x, z: b.spot.z, yaw });
      if (sleeping[i]) out.push({ id: 'sleeper', key: b.plate, state: (stir[i] ?? 0) >= STIRRING_FROM ? 'stirring' : 'asleep', x: b.spot.x, z: b.spot.z, yaw });
    });
    for (const o of run.followers) {
      const at = run.trail.get(o);
      if (at) out.push({ id: 'follower', key: o, state: 'on', x: at.x, z: at.z, yaw: propYawFromScene(Math.atan2(c.player.x - at.x, -(c.player.z - at.z))) });
    }
    return out;
  }

  return { id: 'deep.burrow', step, uses, rules, hud, props };
}
