import type { TimePoint } from '../../core/clock';
import { anchorOf } from '../../core/grid';
import { CAST, type NpcId } from '../../people/cast';
import { OWN_HUSK, huskOf, ownerOf } from '../../people/husks';
import { arrived, isAlive } from '../../people/lives';
import { placeSpot } from '../../people/places';
import { hasFlag } from '../../people/state';
import type { Beat, Pt, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { presentIds } from '../ending';
import {
  allTrust, exitEnding, exitRoll, exitSites, fireAt, newTally, standLayout, standOver, standTargets, standUse, walkOutRoute,
  type ExitTally, type StandLayout, type StandUse,
} from '../exitStand';
import { aimAt, aimRay } from '../gun';
import { mission } from '../ids';
import { completeMission } from '../missions';
import { gateLines, insideGate } from '../sites';
import type { StorySave } from '../state';
import { aim, targetSlot } from '../targets';

// The exit night (stage 6, Decisions 15 to 23). At dusk on the night the council chose, everyone alive and come follows
// you from the fire to the exit door, with the night and the gates held; no Husk takes anyone on the way. The door opens
// on your twenty Husks standing on the grass beyond, Mara hands you the gun, and you stand armed in the doorway: a hit
// frees that Husk's person, who walks out; a shot person is cut away, never shown; a miss loses a bullet. When the stand
// is over, the arithmetic (story/exitStand) gives endings 1, 2, 3, 4 or 8. Nothing of the stand is saved: a reload
// starts again from the dawn save of the exit's day, where `final.live` is false.
// With the gun stolen (`gunOut`, the stolen-gun line begun) the night never starts: the box is empty, the line holds the
// run to its own endings (5, 6, 7 or 9), and the exit door then opens on your own Husk alone, never on this stand too.

/** Seconds from the stand's end to the ending. */
export const RESOLVE_SECONDS = 6;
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

const STAND_REACH = 3;
const STAND_PRIORITY = 10;

type Final = NonNullable<StorySave['final']>;
type Phase = 'walk' | 'open' | 'stand' | 'resolve' | 'done';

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
      if (owner !== null && owner !== 'you' && !walking.has(owner)) walking.set(owner, 0);
    } else {
      out.push({ kind: 'cut' }, { kind: 'huskDown', id: huskOf(hit.id) });
    }
  }

  function standStep(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[], t: ExitTally, l: StandLayout): void {
    for (const input of inputs) if (input.kind === 'fire' && !standOver(t, huskIds)) fire(c, t, l, input.yaw, input.pitch, out);
    const offer = standUse(t);
    if (offer === 'lowerGun' && used(inputs, 'lowerGun')) {
      const agreed = allTrust(c.people);
      out.push({ kind: 'say', who: 'mara', text: agreed ? AGREED : REFUSED });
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
      if (phase === 'walk' && inputs.some((i) => i.kind === 'panel' && i.result === 'win')) {
        huskIds = [OWN_HUSK, ...f.column.map((id) => huskOf(id))].sort((a, b) => a - b);
        layout = standLayout(c.world.exit, c.seed, huskIds, f.column);
        tally = null;
        walking.clear();
        routes.clear();
        gone.clear();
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
      if (phase === 'stand' && tally && layout) standStep(c, inputs, out, tally, layout);
      else if (phase === 'resolve' && tally) {
        resolving += c.dt;
        if (resolving < RESOLVE_SECONDS) return;
        completeMission(c.people, 'end', c.tp.day, undefined, c.book ?? {});
        out.push({ kind: 'end', n: exitEnding(tally, huskIds, c.book ?? {}), ending: exitRoll(tally, f.column) });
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
      if (phase === 'stand' && tally && layout) return { gun: { bullets: tally.bullets, targets: standTargets(tally, layout) }, items: null };
      return {};
    },
    uses(c): readonly StoryUse[] {
      if (!liveOf(c) || phase !== 'stand' || !tally || !layout) return [];
      const use = standUse(tally);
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
