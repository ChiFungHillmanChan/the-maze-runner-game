import { CONFIG } from '../../config';
import type { TimePoint } from '../../core/clock';
import { SIDE_UNIT, anchorOf, cellCenter, worldToCell } from '../../core/grid';
import type { ExitPlacement } from '../../core/placements';
import { isYard } from '../../core/sectors';
import type { NpcId } from '../../people/cast';
import { killNpc } from '../../people/lives';
import { placeSpot, type Spot } from '../../people/places';
import { hasFlag } from '../../people/state';
import type { Beat, PropView, SceneSite, StageCall, StoryCtx, StoryCue, StoryRules } from '../beat';
import { columnFor, endingFor, presentIds } from '../ending';
import { F, mission } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { gateLines, insideGate, nearestGate } from '../sites';
import type { StorySave } from '../state';
import { aim, personTarget, targetSlot } from '../targets';

// Act 4 (C23, C24, C25): the council, the evening's choice, the final run as a column, and the win. The run lives in the
// save's `story.final`: `live` from its dusk until the door opens, the column it formed, and those a Husk has taken.

const { FINAL, FIRE } = CONFIG;

/** How far past the exit's wall the ending's `beyond` anchor lies: the grass the column walks out onto. */
const BEYOND_METRES = 8;

const MISSED_TOAST = 'Tonight is not the night. You are not home. Rook will keep it for the next dusk.';

type Final = NonNullable<StorySave['final']>;

const finalOf = (c: StoryCtx): Final | null => c.story.final;
const liveOf = (c: StoryCtx): Final | null => (c.story.final?.live ? c.story.final : null);
/** The column's people still on their feet: the formed column less those taken. */
const following = (f: Final): NpcId[] => f.column.filter((id) => !f.taken.includes(id));

/**
 * Whether the final's night may start (P4-PF4, P4-X18): by the clock's own point and not by an event that a jump, a wake
 * or a reload may have skipped, on or after the final's day and in the dusk or the night. Never in daylight or at dawn:
 * a later day, or a wake that skipped the whole night, waits for its own dusk.
 */
const dueAt = (tp: TimePoint, day: number): boolean => tp.day >= day && (tp.phase === 'dusk' || tp.phase === 'night');

const yawAlong = (x: number, z: number): number => Math.atan2(x, -z);

/**
 * Where the exit door is and the grass beyond it, from the world's exit: the ending's anchors. The one place they are
 * worked out: the ending's cue takes them from here, and so does the shots page's ending view (dev/shots).
 */
export function exitSites(exit: Pick<ExitPlacement, 'cell' | 'side'>): SceneSite {
  const { cell, side } = exit;
  const [ux, uz] = SIDE_UNIT[side];
  const centre = cellCenter(cell);
  const yaw = yawAlong(ux, uz);
  const half = CONFIG.CELL / 2;
  return {
    exit: { x: centre.x + ux * half, z: centre.z + uz * half, yaw },
    beyond: { x: centre.x + ux * (half + BEYOND_METRES), z: centre.z + uz * (half + BEYOND_METRES), yaw },
  };
}

/**
 * The run's four beams (P4-X35): one timber jammed across each held gate's opening, each with its own key, so all four
 * show at once. Yawed as a scene places one at a spot (P4-X27: a scene's prop yaw is minus its spot's), the frame the
 * jamming scene leaves the player's own gate in.
 */
function beams(): PropView[] {
  return gateLines().map((g) => {
    const at = insideGate(g, 0);
    return { id: 'timber', key: `timber.${g.gate}`, state: 'jammed', x: at.x, z: at.z, yaw: -at.yaw };
  });
}

/** The gate nearest the sealed zone's door, and the spot FINAL.gateIn m inside it, facing in. */
function gateSpot(c: StoryCtx): Spot {
  return insideGate(nearestGate(c.world.base.sealed.outside), FINAL.gateIn);
}

export function makeFinalBeats(): Beat[] {
  /** For the guide: Rook's place for the council, and the exit door's, written afresh in place (story/targets). */
  const rookAt = targetSlot('council'), exitAt = targetSlot('final');
  /** The world exitAt was worked out for: the exit never moves in a run, so once a world. */
  let exitOf: StoryCtx['world'] | null = null;
  /** The council has been cued this session. A reload before the choice plays it once more. */
  let councilCued = false;
  /** The exit has opened and the ending is playing: the column is out of reach of the Husks. */
  let won = false;
  /**
   * The jamming scene (finalStart) is cued and not yet over: it shows the beams going in, a gate at a time, so the run's
   * own wait for it. A reload into the live run never plays it, and has them at once.
   */
  let jamming = false;

  const council: Beat = {
    id: 'final.council',
    talksOnEnd: (id) => id === 'council', // Rook's talk, on the step after the council ends
    step(c, inputs, out: StoryCue[]) {
      const flags = c.people.story.flags;
      if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'council')) out.push({ kind: 'talk', npc: 'rook' });
      if (finalOf(c)) return;
      const tonight = hasFlag(c.people, F.tonight), tomorrow = hasFlag(c.people, F.tomorrow);
      if (tonight || tomorrow) {
        // Tonight is a night that has not begun: by dusk it is too late, and it becomes tomorrow's.
        // A stale flag (set on an earlier day) never puts the night in the past: it counts from today.
        const on = Math.max(tonight ? flags[F.tonight] : flags[F.tomorrow], c.tp.day);
        c.story.final = { day: tonight && c.tp.phase === 'day' ? on : on + 1, live: false, column: [], taken: [] };
        c.story.items.swings += FINAL.brands * FIRE.brandSwings;
        completeMission(c.people, 'council', c.tp.day);
        return;
      }
      if (hasFlag(c.people, F.council) && !councilCued && c.talking === null) {
        councilCued = true;
        out.push({ kind: 'scene', id: 'council', site: { campfire: placeSpot('campfire', 0), crowd: presentIds(c) } });
      }
    },
    /** For the guide: Rook, to tell and then to answer, until the night of the run is chosen. */
    hud(c) {
      const rook = !finalOf(c) && missionStatus('council', c.people.story.flags, c.tp.day) === 'open' ? personTarget(c, 'rook', rookAt) : null;
      return rook ? { target: rook } : {};
    },
  };

  const start: Beat = {
    id: 'final.start',
    step(c, _inputs, out: StoryCue[]) {
      const f = finalOf(c);
      // A finished run is not started again: its dusk is past, and the mission says it was run.
      if (!f || f.live || hasFlag(c.people, mission('final')) || !dueAt(c.tp, f.day)) return;
      if (!c.player.inBase) {
        // Out in the maze when the night came: Rook keeps the run for the next dusk.
        f.day = c.tp.day + 1;
        out.push({ kind: 'toast', text: MISSED_TOAST });
        return;
      }
      f.live = true;
      f.column = columnFor(c);
      f.taken = [];
      jamming = true;
      const spot = gateSpot(c);
      out.push({ kind: 'finalSave', spot }, { kind: 'scene', id: 'finalStart', site: { gate: spot, crowd: f.column } });
    },
  };

  const run: Beat = {
    id: 'final.run',
    step(c, inputs, out: StoryCue[]) {
      if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'finalStart')) jamming = false;
      const f = liveOf(c);
      if (!f) return;
      // The win: the door opens on the ending. From then the column is out, and no Husk takes anyone more.
      if (inputs.some((i) => i.kind === 'panel' && i.result === 'win')) {
        won = true;
        const ending = endingFor(c.people, c.story);
        out.push({ kind: 'scene', id: 'ending', site: { ...exitSites(c.world.exit), crowd: ending.out } });
      }
      // A Husk within the catch of the last follower takes them, and goes. Not one back in the Yard: the gates are held
      // all the run and no Husk comes into the Yard, so one that reaches them reaches over the line (as for the player).
      for (const h of won ? [] : c.husks) {
        if (h.mode === 'flee' || h.mode === 'stunned') continue;
        const last = following(f).at(-1);
        const at = c.poses.find((p) => p.id === last);
        if (last === undefined || !at || Math.hypot(h.x - at.x, h.z - at.z) > FINAL.catch || isYard(worldToCell(at.x, at.z))) continue;
        f.taken.push(last);
        killNpc(c.people, last, c.tp.day);
        out.push({ kind: 'removeHusk', id: h.id }, { kind: 'sound', id: 'scream', at: { x: at.x, z: at.z } });
      }
      // The story is finished when the ending has played.
      if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'ending')) {
        completeMission(c.people, 'final', c.tp.day);
        completeMission(c.people, 'end', c.tp.day);
        out.push({ kind: 'end', ending: endingFor(c.people, c.story) });
        f.live = false;
        won = false;
      }
    },
    rules(c): Partial<StoryRules> {
      return liveOf(c) ? { holdNight: true, gatesHeld: true, noisy: true, sleep: false, exitLive: true } : {};
    },
    /** For the guide: the exit door, where its panel is used from, all the run until it opens. */
    hud(c) {
      if (!liveOf(c) || won) return {};
      if (exitOf !== c.world) {
        const at = anchorOf(c.world.exit.cell, c.world.exit.side);
        aim(exitAt, at.x, at.z, 'exit door');
        exitOf = c.world;
      }
      return { target: exitAt };
    },
    /** The four beams while the gates are held: from the end of the jamming scene to the door's opening. */
    props(c): readonly PropView[] {
      return liveOf(c) && !won && !jamming ? beams() : [];
    },
    stage(c): readonly StageCall[] {
      const f = liveOf(c);
      if (!f) return [];
      const on = following(f);
      return [
        ...on.map((id, index): StageCall => ({ id, role: { kind: 'column', index } })),
        ...f.taken.map((id): StageCall => ({ id, role: { kind: 'hidden' } })),
      ];
    },
  };

  return [council, start, run];
}
