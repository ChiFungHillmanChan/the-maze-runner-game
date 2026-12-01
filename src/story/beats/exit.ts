import type { TimePoint } from '../../core/clock';
import { anchorOf } from '../../core/grid';
import { CAST, type NpcId } from '../../people/cast';
import { HUSK_HOLDS, OWN_HUSK, huskOf, ownerOf } from '../../people/husks';
import { arrived, isAlive } from '../../people/lives';
import { placeSpot } from '../../people/places';
import { hasFlag } from '../../people/state';
import type { Beat, Pt, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { presentIds } from '../ending';
import {
  allTrust, exitEnding, exitRoll, exitSites, fireAt, newTally, standLayout, standOver, standTargets, standUse, walkOutRoute,
  type ExitTally, type StandLayout, type StandUse,
} from '../exitStand';
import { GUN_BULLETS, aimAt, aimRay } from '../gun';
import { mission } from '../ids';
import { completeMission } from '../missions';
import { catchSite } from '../movies';
import { readFor } from '../scene';
import { gateLines, insideGate } from '../sites';
import type { StorySave } from '../state';
import { aim, targetSlot } from '../targets';

// The exit night (stage 6, Decisions 15 to 23). At dusk on the night the council chose, everyone alive and come follows
// you from the fire to the exit door, with the night and the gates held; no Husk takes anyone on the way. The door opens
// on your twenty Husks standing on the grass beyond, Mara hands you the gun, and you stand armed in the doorway: a hit
// frees that Husk's person, who walks out; a shot person is cut away, never shown; a miss loses a bullet. When the stand
// is over, the arithmetic (story/exitStand) gives endings 1, 2, 3, 4 or 8; a stand that freed nobody is ending 10, the
// Husks' own. While the gun is up the HUD says what the stand waits for (STAND_LINES), so no state of it is without a
// word. Nothing of the stand is saved: a reload starts again from the dawn save of the exit's day, where `final.live`
// is false.
// A Husk that goes down gives its person their memory back (spec 6.2): they say what it held (people/husks HUSK_HOLDS),
// one line at a time. A line with none waiting stays up until it is read; with others waiting it gives way sooner
// (sayFor), so the lines keep pace with the shots. The ending waits for the line that is up, RESOLVE_MAX at the most:
// lines still waiting then are not said. The endings book is told whose Husk it was as it goes down (the `freed` cue),
// said or not, so the journal's People tab keeps every line.
// With the gun stolen (`gunOut`, the stolen-gun line begun) the night never starts: the box is empty, the line holds the
// run to its own endings (5, 6, 7 or 9), and the exit door then opens on your own Husk alone, never on this stand too.

/** Seconds from the stand's end to the ending, at the least: it waits for the line that is up to be read as well. */
export const RESOLVE_SECONDS = 6;
/** Seconds from the stand's end to the ending, at the most: the lines still waiting then are not said. */
export const RESOLVE_MAX = 8;
/** Seconds a line said at the stand keeps the strip with one line waiting on it, and with many. */
export const SAY_SECONDS = 3.5;
export const SAY_MIN = 1.5;
/** Seconds less for each line more that waits. */
const SAY_STEP = 0.5;

/** Seconds the line that is up keeps the strip with `waiting` lines behind it (1 or more): less as they grow, never under SAY_MIN. */
export const sayFor = (waiting: number): number => Math.max(SAY_MIN, SAY_SECONDS - SAY_STEP * (waiting - 1));
/** Seconds a freed person walks before they may be hidden, once nobody can see them. */
export const WALK_OUT_SECONDS = 12;
export const MISSED_TOAST = 'Tonight is not the night. You are not home. Rook will keep it for the next dusk.';
export const YOU_FREE = 'Your own Husk is down. You can walk out.';
export const AGREED = 'Then nobody fires. We stay. All of us, together.';
export const REFUSED = 'No. Not after all of this.';
export const STAND_PROMPTS: Readonly<Record<StandUse, { prompt: string; verb: string }>> = {
  lowerGun: { prompt: 'Ask everyone not to fire', verb: 'Lower' },
  walkOut: { prompt: 'Walk out', verb: 'Walk out' },
  stayBehind: { prompt: 'Stay behind, and let them go', verb: 'Stay' },
};
/**
 * What the stand waits for, as the HUD's objective while the gun is up (review SL-7): a refused ask, or a shot that
 * leaves no choice on Use, never leaves the player with no prompt and no word. `empty` is the wait before ending 10.
 */
export const STAND_LINES = {
  shoot: 'Shoot a Husk to set its person free.',
  refused: 'They will not stay. Shoot a Husk to set its person free.',
  free: 'Your own Husk is down. Free the others, or walk out now.',
  last: 'Only your own Husk is left. Shoot it and walk out, or stay behind.',
  lastAfterShot: 'Only your own Husk is left. Shoot it to walk out.',
  empty: 'The gun is empty and nobody is free. The Husks are coming.',
} as const;

const STAND_REACH = 3;
const STAND_PRIORITY = 10;

type Final = NonNullable<StorySave['final']>;
/** `taken`: ending 10 is cued (nobody was freed), and the night stays held until its reload builds new beats. */
type Phase = 'walk' | 'open' | 'stand' | 'resolve' | 'taken' | 'done';

const liveOf = (c: StoryCtx): Final | null => (c.story.final?.live ? c.story.final : null);

/**
 * Whether the exit's night may start (P4-PF4, P4-X18): by the clock's own point and not by an event that a jump, a wake
 * or a reload may have skipped, on or after its day and in the dusk or the night. Never in daylight or at dawn.
 */
const dueAt = (tp: TimePoint, day: number): boolean => tp.day >= day && (tp.phase === 'dusk' || tp.phase === 'night');

/** Everyone who follows you (Decision 15): the cast alive and come by `day`, in cast order. */
function columnOn(c: StoryCtx, day: number): NpcId[] {
  return CAST.filter((d) => isAlive(c.people, d.id) && arrived(c.people, d.id, day)).map((d) => d.id);
}

/**
 * The four beams while the gates are held (P4-X35): one timber across each held gate's opening, each with its own key,
 * so all four show at once, yawed as a scene places one at a spot (P4-X27: a scene's prop yaw is minus its spot's).
 */
function beams(): PropView[] {
  return gateLines().map((g) => {
    const at = insideGate(g, 0);
    return { id: 'timber', key: `timber.${g.gate}`, state: 'jammed', x: at.x, z: at.z, yaw: -at.yaw };
  });
}

const used = (inputs: readonly StoryInput[], use: StandUse): boolean => inputs.some((i) => i.kind === 'use' && i.use === use);

/** The stand's line on the HUD: what it waits for now. */
function standLine(t: ExitTally, huskIds: readonly number[]): string {
  if (t.freed.includes(OWN_HUSK)) return STAND_LINES.free;
  if (huskIds.every((id) => id === OWN_HUSK || t.freed.includes(id) || t.gone.includes(id))) return t.killed.length > 0 ? STAND_LINES.lastAfterShot : STAND_LINES.last;
  return t.asked === 'refused' && t.bullets === GUN_BULLETS ? STAND_LINES.refused : STAND_LINES.shoot;
}

/** `gunOut`: whether the gun was stolen from the box this session (the stolen-gun line has begun; a reload builds new beats). */
export function makeExitBeats(gunOut: () => boolean = () => false): Beat[] {
  /** For the guide: the exit door, worked out once a world (the exit never moves in a run). */
  const exitAt = targetSlot('final');
  let exitOf: StoryCtx['world'] | null = null;
  let phase: Phase = 'walk';
  /** finalStart is cued and not yet over: it shows the beams going in, so the run's own wait for it. */
  let jamming = false;
  let layout: StandLayout | null = null;
  let huskIds: number[] = [];
  let tally: ExitTally | null = null;
  let resolving = 0;
  /** Each freed person's seconds of walking out, their route, and those walked out of sight. */
  const walking = new Map<NpcId, number>();
  const routes = new Map<NpcId, readonly Pt[]>();
  const gone = new Set<NpcId>();
  /**
   * The lines waiting to be said at the stand, in order; the seconds the line now on the strip has been up, and the
   * seconds it stays up by itself (readFor its text: the strip takes it down then). Nothing is up before the first.
   */
  const lines: Extract<StoryCue, { kind: 'say' }>[] = [];
  let up = 0, upFor = 0;

  /**
   * The next line waiting takes the strip (a newer `say` replaces the one up) once the line up has been read, or has
   * had sayFor the lines waiting, whichever is sooner: no line covers another before its time, and they keep pace.
   */
  function speak(out: StoryCue[]): void {
    if (lines.length === 0 || up < Math.min(upFor, sayFor(lines.length))) return;
    const next = lines.shift()!;
    out.push(next);
    up = 0;
    upFor = readFor(next.text);
  }

  const start: Beat = {
    id: 'exit.start',
    step(c, inputs, out: StoryCue[]) {
      if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'finalStart')) jamming = false;
      const f = c.story.final;
      // A finished night is not started again: the mission says it was run. Nor one whose gun is stolen: there is none to hand you.
      if (!f || f.live || hasFlag(c.people, mission('final')) || !dueAt(c.tp, f.day) || gunOut()) return;
      if (!c.player.inBase) {
        // Out in the maze when the night came: Rook keeps it for the next dusk.
        f.day = c.tp.day + 1;
        out.push({ kind: 'toast', text: MISSED_TOAST });
        return;
      }
      f.live = true;
      f.column = columnOn(c, c.tp.day);
      f.taken = [];
      phase = 'walk';
      jamming = true;
      out.push({ kind: 'scene', id: 'finalStart', site: { campfire: placeSpot('campfire', 0), crowd: presentIds(c) } });
    },
  };

  /** The Husk still standing nearest you: the one that takes you when nobody is freed (your own always stands then). */
  function nearestHusk(t: ExitTally, l: StandLayout): Pt | null {
    let best: Pt | null = null, bestD = Infinity;
    for (const h of l.husks) {
      if (t.freed.includes(h.id) || t.gone.includes(h.id)) continue;
      const d = Math.hypot(h.x - l.you.x, h.z - l.you.z);
      if (d < bestD) [best, bestD] = [h, d];
    }
    return best;
  }

  /** The stand's shot: what the ray from your eye meets first, and what that does. */
  function fire(c: StoryCtx, t: ExitTally, l: StandLayout, yaw: number, pitch: number, out: StoryCue[]): void {
    if (t.bullets <= 0) return;
    const hit = aimAt(aimRay(c.player.x, c.player.z, yaw, pitch), standTargets(t, l));
    fireAt(t, hit);
    out.push({ kind: 'sound', id: 'shot', at: { x: c.player.x, z: c.player.z } });
    if (hit === null) return;
    if (hit.kind === 'husk') {
      out.push({ kind: 'huskDown', id: hit.id });
      if (hit.id === OWN_HUSK) out.push({ kind: 'toast', text: YOU_FREE });
      const owner = ownerOf(hit.id);
      if (owner !== null) {
        // What it held, in its person's words (yours has no speaker), and the book hears of it at once.
        lines.push({ kind: 'say', who: owner === 'you' ? null : owner, text: HUSK_HOLDS[owner] });
        out.push({ kind: 'freed', who: owner });
      }
      if (owner !== null && owner !== 'you' && !walking.has(owner)) walking.set(owner, 0);
    } else {
      out.push({ kind: 'cut' }, { kind: 'huskDown', id: huskOf(hit.id) });
      // The cut takes the line that was being said off the strip (a person shot says no more: NF-3), so that line's
      // time is over here too: one waiting is said after the cut, in this step, and the ending waits for none that is gone.
      upFor = 0;
    }
  }

  function standStep(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[], t: ExitTally, l: StandLayout): void {
    for (const input of inputs) if (input.kind === 'fire' && !standOver(t, huskIds)) fire(c, t, l, input.yaw, input.pitch, out);
    const offer = standUse(t, huskIds);
    if (offer === 'lowerGun' && used(inputs, 'lowerGun')) {
      const agreed = allTrust(c.people);
      lines.push({ kind: 'say', who: 'mara', text: agreed ? AGREED : REFUSED });
      t.asked = agreed ? 'agreed' : 'refused';
    } else if (offer === 'walkOut' && used(inputs, 'walkOut')) t.choice = 'walk';
    else if (offer === 'stayBehind' && used(inputs, 'stayBehind')) t.choice = 'stay';
    if (standOver(t, huskIds)) {
      phase = 'resolve';
      resolving = 0;
    }
  }

  const door: Beat = {
    id: 'exit.door',
    step(c, inputs, out: StoryCue[]) {
      const f = liveOf(c);
      if (!f) return;
      for (const id of walking.keys()) walking.set(id, walking.get(id)! + c.dt);
      up += c.dt;
      if (phase === 'walk' && inputs.some((i) => i.kind === 'panel' && i.result === 'win')) {
        huskIds = [OWN_HUSK, ...f.column.map((id) => huskOf(id))].sort((a, b) => a - b);
        layout = standLayout(c.world.exit, c.seed, huskIds, f.column);
        tally = null;
        walking.clear();
        routes.clear();
        gone.clear();
        lines.length = 0;
        up = upFor = 0;
        phase = 'open';
        out.push(
          { kind: 'husks', stand: layout.husks.map((h) => ({ id: h.id, x: h.x, z: h.z, yaw: h.yaw })) },
          { kind: 'scene', id: 'ending', site: { ...exitSites(c.world.exit) } },
        );
        completeMission(c.people, 'final', c.tp.day, undefined, c.book ?? {});
        return;
      }
      if (phase === 'open' && layout && inputs.some((i) => i.kind === 'sceneDone' && i.id === 'ending')) {
        out.push({ kind: 'place', spot: { ...layout.you } });
        tally = newTally();
        phase = 'stand';
        return;
      }
      if (phase === 'stand' && tally && layout) {
        standStep(c, inputs, out, tally, layout);
        speak(out);
      } else if (phase === 'resolve' && tally && layout) {
        resolving += c.dt;
        // The ending waits for the line that is up to be read, and for those waiting while one can still have its
        // least time, but RESOLVE_MAX at the most: what waits then is never said (the People tab has every line).
        if (resolving < RESOLVE_MAX && (resolving < RESOLVE_SECONDS || lines.length > 0 || up < upFor)) {
          if (resolving + SAY_MIN <= RESOLVE_MAX) speak(out);
          return;
        }
        lines.length = 0;
        const n = exitEnding(tally, huskIds, c.book ?? {});
        if (n === 10) {
          // Nobody was freed, so nobody leaves and the run is not won: the Husks take you, at the nearest one standing.
          out.push({ kind: 'ending', n, site: catchSite(layout.you, nearestHusk(tally, layout)) });
          phase = 'taken';
          return;
        }
        completeMission(c.people, 'end', c.tp.day, undefined, c.book ?? {});
        out.push({ kind: 'end', n, ending: exitRoll(tally, f.column) });
        phase = 'done';
        f.live = false;
      }
    },
    rules(c): Partial<StoryRules> {
      if (!liveOf(c)) return {};
      if (phase === 'walk') return { holdNight: true, gatesHeld: true, exitLive: true, sleep: false };
      if (phase === 'open') return { holdNight: true, gatesHeld: true, sleep: false };
      return { pace: 0, sprint: false, armed: true, holdNight: true, sleep: false };
    },
    hud(c): Partial<StoryHud> {
      if (!liveOf(c)) return {};
      if (phase === 'walk') {
        if (exitOf !== c.world) {
          const at = anchorOf(c.world.exit.cell, c.world.exit.side);
          aim(exitAt, at.x, at.z, 'exit door');
          exitOf = c.world;
        }
        return { target: exitAt };
      }
      if (phase === 'stand' && tally && layout) {
        return { objective: standLine(tally, huskIds), gun: { bullets: tally.bullets, targets: standTargets(tally, layout) }, items: null };
      }
      // The gun emptied with nobody freed: the wait for ending 10, and after its cue.
      if ((phase === 'resolve' || phase === 'taken') && tally && tally.freed.length === 0 && tally.asked !== 'agreed') return { objective: STAND_LINES.empty };
      return {};
    },
    uses(c): readonly StoryUse[] {
      if (!liveOf(c) || phase !== 'stand' || !tally || !layout) return [];
      const use = standUse(tally, huskIds);
      if (use === null) return [];
      const { x, z } = layout.you;
      return [{ use, x, z, reach: STAND_REACH, priority: STAND_PRIORITY, ...STAND_PROMPTS[use] }];
    },
    /** The beams from the end of finalStart until the door opens; the world beyond from then on. */
    props(c): readonly PropView[] {
      if (!liveOf(c)) return [];
      if (phase === 'walk') return jamming ? [] : beams();
      const beyond = exitSites(c.world.exit).beyond!;
      return [{ id: 'beyond', state: 'on', x: beyond.x, z: beyond.z, yaw: beyond.yaw }];
    },
    stage(c): readonly StageCall[] {
      const f = liveOf(c);
      if (!f) return [];
      if (phase === 'walk') return f.column.map((id, index): StageCall => ({ id, role: { kind: 'column', index } }));
      if (!layout) return [];
      const t = tally;
      return layout.people.map((p): StageCall => {
        if (t?.killed.includes(p.id)) return { id: p.id, role: { kind: 'hidden' } };
        const walked = walking.get(p.id);
        if (walked === undefined) return { id: p.id, role: { kind: 'hold', spot: { x: p.x, z: p.z, yaw: p.yaw }, motion: 'idle' } };
        if (gone.has(p.id) || (walked >= WALK_OUT_SECONDS && !c.seenBy(p.id))) {
          gone.add(p.id);
          return { id: p.id, role: { kind: 'hidden' } };
        }
        let route = routes.get(p.id);
        if (!route) routes.set(p.id, (route = walkOutRoute(c.world.exit, p)));
        return { id: p.id, role: { kind: 'guide', route } };
      });
    },
  };

  return [start, door];
}
