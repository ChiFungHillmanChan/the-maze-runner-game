import { CONFIG } from '../../config';
import { OWN_HUSK } from '../../people/husks';
import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { hasEnding } from '../book';
import { mouthAt } from '../burrow';
import { newDeep, type DeepState } from '../deep';
import { exitSites, standLayout, type StandLayout } from '../exitStand';
import { aimAt, aimRay } from '../gun';
import {
  BLOCKER, TRAPPED_SECONDS, blockSpots, blockTargets, doorTargets, fireLine, leaveAlone, lineEnding, newGunLine, putDown, reachDoor, wayOut,
  type GunLine,
} from '../gunLine';
import { remembers } from '../ids';
import { aim, targetSlot } from '../targets';
import { YOU_FREE } from './exit';

// The stolen-gun line (stage 7, spec 6.3 and 10.3, Decisions 12 to 20). It starts when the `gunTaken` scene ends: you
// stand armed and still with Ivo 4 m ahead. Put the gun down, or empty it, and you are caught: ending 9. A shot that
// meets Ivo is a cut to black, and he is hidden from then on. With the way out known you run for the exit door, where
// your own Husk stands alone; down it and walk out: ending 5. With only the way down known (stage 10) you run for the
// mouth by the sealed zone, and below for the heart, where the burrow beat takes the shot: ending 7. With 13 in the book
// and neither known, a Husk followed home is the way on (the endings table's own road to 7): the flight says so, the
// Husks keep walking home through its held night, and its hole is the way down. With no way on, the beat waits
// TRAPPED_SECONDS and cues `lastBullet`: ending 6, never shown, and never a choice (no use, prompt or line of this beat
// offers it or names it).
// The line's state lives only here: every live phase holds the night and refuses sleep, so no save is written on it.

export const BLOCK_OBJECTIVE = 'Ivo is in your way.';
export const FLIGHT_OBJECTIVE = 'Get to the exit door.';
export const BELOW_FLIGHT = 'Find the heart of the roots.';
export const FOLLOW_OBJECTIVE = 'Follow a Husk home.';
export const DOOR_OBJECTIVE = 'Your own Husk is waiting beyond the door.';
export const OUT_OBJECTIVE = 'Walk out.';
export const PUT_DOWN = { prompt: 'Put the gun down', verb: 'Lower' } as const;
export const LEAVE_ALONE = { prompt: 'Walk out, alone', verb: 'Walk out' } as const;

const USE_REACH = 3;
const USE_PRIORITY = 10;
const SPOTS = blockSpots();

const BLOCK_RULES: Partial<StoryRules> = Object.freeze({ pace: 0, sprint: false, armed: true, holdNight: true, sleep: false });
const FLIGHT_RULES: Partial<StoryRules> = Object.freeze({ holdNight: true, gatesHeld: true, exitLive: true, sleep: false });
const DOOR_RULES: Partial<StoryRules> = Object.freeze({ pace: 0, sprint: false, armed: true, holdNight: true, gatesHeld: true, sleep: false });
const TRAPPED_RULES: Partial<StoryRules> = Object.freeze({ pace: 0, sprint: false, holdNight: true, sleep: false });
const NO_RULES: Partial<StoryRules> = Object.freeze({});

/** The way down is known: 13 in the book and Pell remembers. */
export function wayDown(c: Pick<StoryCtx, 'book' | 'people'>): boolean {
  return hasEnding(c.book ?? {}, 13) && remembers(c.people.story.flags, 'pell');
}

/**
 * Seconds the Husks' road must look shut before it is: longer than a Husk that sank with you close behind takes to
 * leave its hole (homing FOLLOW_AFTER), so the last one out, followed home, never reads as the road gone.
 */
export const ROAD_SHUT_AFTER = 5;

/**
 * A Husk can be followed home (spec 10.3, ending 7: "you follow a Husk home to the first root and shoot it"): with 13 in
 * the book its hole is left open (beats/home), so that is a way on. It is open while you are below, while a hole stands
 * open, and until the held night has no Husk left out to follow: the flight's one night never ends, and each Husk goes
 * home once.
 */
export function huskRoad(c: Pick<StoryCtx, 'book' | 'tp' | 'husks'>, deep: Pick<DeepState, 'below' | 'sunk'>): boolean {
  if (!hasEnding(c.book ?? {}, 13)) return false;
  if (deep.below || deep.sunk !== null) return true;
  return !(c.tp.phase === 'night' && c.tp.t >= CONFIG.FINAL.holdAt && c.husks.length === 0);
}

export interface GunLineBeat extends Beat {
  /** The line as it stands, or null before the gun is taken. */
  line(): GunLine | null;
}

/** `deep` is what the deep's beats share (stage 10): the flight reads whether you are below, now the way down is a way on. */
export function gunLineBeat(deep: DeepState = newDeep()): GunLineBeat {
  let line: GunLine | null = null;
  /** The door's stand, once the door is open: your own Husk alone on the landing. */
  let layout: StandLayout | null = null;
  /** Seconds the Husks' road, the flight's only way on, has looked shut (ROAD_SHUT_AFTER). */
  let shutFor = 0;
  const doorAt = targetSlot();

  /** The exit or Pell's map: a way on that never shuts. */
  const knownWay = (c: StoryCtx): boolean => wayOut(c.people.story.flags) || wayDown(c);

  /** A shot along the look: what it meets first, and what that does to the line. */
  function fire(c: StoryCtx, g: GunLine, yaw: number, pitch: number, out: StoryCue[]): void {
    if ((g.phase !== 'block' && g.phase !== 'door') || g.bullets <= 0) return;
    const targets = g.phase === 'block' ? blockTargets(g) : layout ? doorTargets(g, layout) : [];
    const hit = aimAt(aimRay(c.player.x, c.player.z, yaw, pitch), targets);
    fireLine(g, hit, knownWay(c) || huskRoad(c, deep));
    out.push({ kind: 'sound', id: 'shot', at: { x: c.player.x, z: c.player.z } });
    if (hit === null) return;
    if (hit.kind === 'person') out.push({ kind: 'cut' });
    else if (hit.id === OWN_HUSK) out.push({ kind: 'huskDown', id: OWN_HUSK }, { kind: 'toast', text: YOU_FREE });
  }

  /** The exit door opened on the flight: your own Husk stood beyond it, and you in the doorway. */
  function openDoor(c: StoryCtx, g: GunLine, out: StoryCue[]): void {
    layout = standLayout(c.world.exit, c.seed, [OWN_HUSK], []);
    out.push(
      { kind: 'husks', stand: layout.husks.map((h) => ({ id: h.id, x: h.x, z: h.z, yaw: h.yaw })) },
      { kind: 'place', spot: { ...layout.you } },
    );
    reachDoor(g);
  }

  /**
   * The flight on the Husks' road alone: while it is open nothing changes, and once it has been shut for
   * ROAD_SHUT_AFTER s (every Husk gone home, none followed) there is no way on. A known way never shuts.
   */
  function roadStep(c: StoryCtx, g: GunLine): void {
    if (g.phase !== 'flight' || knownWay(c) || huskRoad(c, deep)) shutFor = 0;
    else if ((shutFor += c.dt) >= ROAD_SHUT_AFTER) g.phase = 'trapped';
  }

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    lineStep(c, inputs, out);
    // The home beat steps after this one: the Husks keep walking home at the held night's mark while they are the way on.
    deep.followHeld = line?.phase === 'flight' && !knownWay(c);
  }

  function lineStep(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    if (line === null) {
      if (!inputs.some((i) => i.kind === 'sceneDone' && i.id === 'gunTaken')) return;
      line = newGunLine();
      layout = null;
      shutFor = 0;
      out.push({ kind: 'place', spot: { ...SPOTS.you } });
      return;
    }
    const g = line;
    if (g.phase === 'trapped') {
      // No way on: nothing is said, shown or offered. Then the one cue.
      g.trappedFor += c.dt;
      if (g.trappedFor >= TRAPPED_SECONDS) {
        out.push({ kind: 'lastBullet' });
        g.phase = 'done';
      }
      return;
    }
    for (const input of inputs) {
      if (input.kind === 'fire') fire(c, g, input.yaw, input.pitch, out);
      else if (input.kind === 'use' && input.use === 'putDown') putDown(g);
      else if (input.kind === 'use' && input.use === 'leaveAlone') leaveAlone(g);
      else if (input.kind === 'panel' && input.result === 'win' && g.phase === 'flight') openDoor(c, g, out);
    }
    roadStep(c, g);
    const n = lineEnding(g);
    if (n !== null) {
      out.push({ kind: 'ending', n });
      g.phase = 'done';
    }
  }

  function rules(): Partial<StoryRules> {
    switch (line?.phase) {
      case 'block': return BLOCK_RULES;
      case 'flight': return FLIGHT_RULES;
      case 'door': return DOOR_RULES;
      case 'trapped': return TRAPPED_RULES;
      default: return NO_RULES;
    }
  }

  function hud(c: StoryCtx): Partial<StoryHud> {
    if (line === null) return {};
    const g = line;
    switch (g.phase) {
      case 'block':
        return { objective: BLOCK_OBJECTIVE, gun: { bullets: g.bullets, targets: blockTargets(g) }, items: null };
      case 'flight': {
        const items = `Bullets ${g.bullets}`;
        // Below, the heart is yours to find: no target. Above, the exit door when the way out is known, else the mouth.
        if (deep.below) return { objective: BELOW_FLIGHT, items, gun: null };
        // Neither known: a Husk's home is the way on, and wherever one goes there is no place to point at.
        if (!knownWay(c)) return { objective: FOLLOW_OBJECTIVE, items, gun: null };
        if (wayOut(c.people.story.flags)) {
          const door = exitSites(c.world.exit).exit!;
          return { objective: FLIGHT_OBJECTIVE, items, gun: null, target: aim(doorAt, door.x, door.z, 'The exit door') };
        }
        const mouth = mouthAt(c.world);
        return { objective: FLIGHT_OBJECTIVE, items, gun: null, target: aim(doorAt, mouth.x, mouth.z, 'The way down') };
      }
      case 'door':
        return {
          objective: g.ownDown ? OUT_OBJECTIVE : DOOR_OBJECTIVE,
          gun: { bullets: g.bullets, targets: layout ? doorTargets(g, layout) : [] },
          items: null,
        };
      case 'trapped':
        return { objective: null, gun: null, items: null };
      default:
        return {};
    }
  }

  function uses(): readonly StoryUse[] {
    if (line === null) return [];
    if (line.phase === 'block') return [{ use: 'putDown', x: SPOTS.you.x, z: SPOTS.you.z, reach: USE_REACH, priority: USE_PRIORITY, ...PUT_DOWN }];
    if (line.phase === 'door' && line.ownDown && layout) {
      return [{ use: 'leaveAlone', x: layout.you.x, z: layout.you.z, reach: USE_REACH, priority: USE_PRIORITY, ...LEAVE_ALONE }];
    }
    return [];
  }

  /** Ivo held in your way until he is shot; the shot hidden from the cut on, until the reload or the run's end. */
  function stage(): readonly StageCall[] {
    if (line === null) return [];
    const calls: StageCall[] = line.shot.map((id) => ({ id, role: { kind: 'hidden' } }));
    if (line.phase === 'block' && !line.shot.includes(BLOCKER)) {
      calls.push({ id: BLOCKER, role: { kind: 'hold', spot: { ...SPOTS.blocker }, motion: 'idle' } });
    }
    return calls;
  }

  /** The world beyond the door, from the door's opening on. */
  function props(c: StoryCtx): readonly PropView[] {
    if (line === null || layout === null) return [];
    const beyond = exitSites(c.world.exit).beyond!;
    return [{ id: 'beyond', state: 'on', x: beyond.x, z: beyond.z, yaw: beyond.yaw }];
  }

  return { id: 'gun.line', step, rules, hud, uses, stage, props, line: () => line };
}
