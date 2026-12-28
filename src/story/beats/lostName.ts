import type { Beat, LostHud, StoryCtx } from '../beat';
import { CONFIG } from '../../config';
import { worldToCell } from '../../core/grid';
import { isYard } from '../../core/sectors';
import { plateOf, rescuedFlag } from '../../people/husks';
import { hasFlag, setFlag } from '../../people/state';
import { huskName, learnedFlag } from '../huskNames';
import { byChalk, callText, chalkOn, chalkRoute, firstLost, lostStage, lostText, stillOpen, LOST_DAYS, type Chalk, type LostStage } from '../lostName';
import { LOST, LOST_FOLLOW } from '../script/s23lost';
import { gateTarget } from '../targets';
import { gateLines } from '../sites';
import { GATES_UNTIL, MEET_AFTER, MEET_EVERY, byGate } from './loop';
import { LIFT, LIFT_SPOT } from '../lift';
import { doorSteps } from './lift';

// The first name (story/lostName; S23): Kit's chalk by day while the name is not known; the nights it can be called, the
// gates held open and that Husk come to meet you, as on the chase's; the way home with them; and, the morning after, a
// word that they are back. The card's part of it goes out on the HUD (LostHud) and is drawn by game/lostCard.

/** On the run once the morning's word was said: the day. */
export const BACK_TOLD = 'lost.back';
/**
 * Seconds between two looks at whether a wall now stands across the chalk: the first to ask for the walls in a step has
 * the whole maze's built (game/storyHost buildCtx), and by day a wall takes longer than this to slide shut.
 */
export const CHALK_LOOK = 1;
/** Seconds into a day before that word: after the waking. */
export const BACK_AFTER = 6;

export function lostNameBeat(): Beat {
  let wait = MEET_AFTER, held = false, stage: LostStage | null = null;
  /** The day their Husk stepped into the lift, until the car brings them up (story/beats/lift): nothing to do but wait. */
  let taken = 0;
  /** Whether they were at the car's rim on the last step: gone from there, the lift has them. */
  let atLift = false;
  let chalk: Chalk | null = null, chalkDay = 0, look = 0;
  let hud: LostHud | null = null;

  /**
   * The chalk as it lies today: drawn each morning, and again only when a wall now stands across it. It stays till the
   * evening of the day it led to the name, which is the way back.
   */
  function draw(c: StoryCtx): Chalk | null {
    const { phase, day } = c.tp;
    const first = firstLost(c.world), today = stage === 'call' && c.people.story.flags[learnedFlag(first.owner)] === day;
    if ((stage !== 'seek' && !today) || (phase !== 'day' && phase !== 'dusk')) return null;
    if (chalk && chalkDay === day) {
      if ((look -= c.dt) > 0) return chalk;
      look = CHALK_LOOK;
      if (stillOpen(chalk.cells, c.walls)) return chalk;
    }
    const cells = chalkRoute(c.world, c.walls, first);
    if (cells.length === 0 && chalk && chalkDay === day) return chalk; // shut in for now: what is drawn stays drawn
    chalkDay = day;
    return cells.length > 0 ? chalkOn(cells, c.walls, first) : null;
  }

  function gates(c: StoryCtx): boolean {
    const { phase, t, day } = c.tp;
    if (stage === null || stage === 'seek' || day > LOST_DAYS.to || (phase !== 'night' && !(phase === 'dusk' && t >= CONFIG.DUSK - CONFIG.GATE_CLOSE))) return false;
    // With them behind you the way in stays open, whatever the hour.
    const due = stage === 'home' ? !c.player.inBase : phase === 'dusk' || t < GATES_UNTIL;
    return due || (held && byGate(c));
  }

  function say(c: StoryCtx): LostHud | null {
    if (stage === null) return null;
    const first = firstLost(c.world), name = huskName(first.owner), plate = plateOf(first.husk);
    const g = gateTarget(gateLines().find((l) => l.gate === first.gate)!), gate = { x: g.x, z: g.z, label: g.label };
    switch (stage) {
      case 'seek': {
        const at = worldToCell(c.player.x, c.player.z);
        return { stage, title: plate, text: lostText(first, LOST.seek), follow: LOST_FOLLOW[first.gate], gate,
          onChalk: chalk !== null && at >= 0 && byChalk(chalk.cells, at), chalk };
      }
      case 'call':
        return { stage, title: plate, text: callText(first), gate, chalk };
      case 'home':
        return { stage, title: name, text: lostText(first, LOST.home), opens: lostText(first, LOST.opens), door: doorSteps(c.story.lift, c.dev, c.tp) };
    }
  }

  return {
    id: 'lostName',
    step(c, _inputs, out) {
      const first = firstLost(c.world), { phase, t, day } = c.tp;
      const them = c.husks.find((h) => h.id === first.husk && h.mode === 'called'), follows = them !== undefined;
      if (follows) taken = 0;
      else if (stage === 'home') {
        taken = day;
        if (atLift) out.push({ kind: 'toast', text: lostText(first, LOST.taken) });
      }
      atLift = them !== undefined && Math.hypot(them.x - LIFT_SPOT.x, them.z - LIFT_SPOT.z) <= LIFT.huskIn;
      // Loaded from a save made with them following: they rise beside you at the next night (game/huskSystem bringBack).
      const away = taken === day || (c.story.husks.called ?? []).includes(first.owner);
      stage = away && !follows ? null : lostStage(c.world, c.people, day, follows);
      chalk = draw(c);
      held = gates(c);
      hud = say(c);

      const cell = worldToCell(c.player.x, c.player.z), inMaze = cell >= 0 && !isYard(cell);
      if (stage !== 'call' || phase !== 'night') wait = MEET_AFTER;
      else if (inMaze && t >= CONFIG.NIGHTS.riseAt + CONFIG.HUSK.emerge && t < GATES_UNTIL && (wait -= c.dt) <= 0) {
        wait = MEET_EVERY;
        out.push({ kind: 'meet', id: first.husk });
      }
      if (phase === 'day' && t >= BACK_AFTER && hasFlag(c.people, rescuedFlag(first.owner)) && !hasFlag(c.people, BACK_TOLD)) {
        setFlag(c.people, BACK_TOLD, day);
        out.push({ kind: 'toast', text: lostText(first, LOST.back) });
      }
    },
    rules: () => (held ? { gatesHeld: true } : {}),
    hud: () => (hud ? { lost: hud } : {}),
  };
}
