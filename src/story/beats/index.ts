import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryTarget, StoryUse } from '../beat';
import { newPieceRun, setPiecesBeat, type PieceRun } from './setPieces';
import { FREE_RULES } from '../beat';
import { newDeep } from '../deep';
import { makeAct1Beats } from './act1';
import { makeBoxBeats } from './box';
import { burrowBeat } from './burrow';
import { liftBeat } from './lift';
import { newLiftRun, type LiftRun } from '../lift';
import { endingsABeat } from './endingsA';
import { climbBeat } from './climb';
import { deadlineBeat } from './deadline';
import { doorBeat } from './door';
import { makeFeatBeats } from './feats';
import { makeFireBeats } from './fire';
import { gunBoxBeat } from './gunBox';
import { homeBeat } from './home';
import { leavingBeat } from './leaving';
import { strikeBeat } from './strike';
import { bellBeat } from './bell';
import { huskNamesBeat } from './huskNames';
import { wallNotesBeat } from './wallNotes';
import { maptubeBeat } from './maptube';
import { memoriesBeat } from './memories';
import { newcomersBeat } from './newcomers';
import { oldCampBeat } from './oldcamp';
import { openBeat } from './open';
import { makeRescueBeats } from './rescue';
import { makeRootBeats } from './roots';
import { truckBeat } from './truck';
import { makeWhisperBeats } from './whisper';
import { worldBeat } from './world';
import { makeLoopBeats } from './loop';
import { lostNameBeat } from './lostName';

/**
 * Every beat of the story, in the order they are stepped (`lift`, the lift's session state, is Game's to read); the feats come last, to see what every other beat did. The
 * deep's beats (stage 10) share one DeepState. The old line's beats are retired (beta stage 01): the stolen-gun line,
 * the false name, the dusk count and its twenty-first, the council, the exit night, giving it back, the sap and Rest,
 * and the old opening (Found, Rook's talk, the tour: beats/opening, kept for the dev bench). The beta's opening steps
 * first. The night-7 deadline (Release) is the default ending: a later stage's own night-7 ending goes ahead of it in
 * this list, and in one step the first ending cued wins (Game's mayBegin).
 */
export function makeBeats(lift: LiftRun = newLiftRun(), pieces: PieceRun = newPieceRun()): Beat[] {
  const deep = newDeep();
  return [
    openBeat(), doorBeat(), gunBoxBeat(), leavingBeat(), bellBeat(),
    ...makeAct1Beats(), ...makeRescueBeats(), maptubeBeat(), newcomersBeat(),
    ...makeWhisperBeats(), ...makeFireBeats(), ...makeRootBeats(), ...makeBoxBeats(),
    // Beta stage 07: the lift, then `_cut/` (the run's LiftRun shared, which Game reads), ahead of the deadline: Recycle
    // Bin at night 7's 21:00 wins over Release.
    liftBeat(lift), burrowBeat(deep, lift),
    deadlineBeat(),
    strikeBeat(), // beta stage 12: the Strike's stand at the fire
    huskNamesBeat(), // beta stage 06: where the Husks' names are learned
    wallNotesBeat(), // beta 15e: the three wall-top name notes
    endingsABeat(), // beta stage 11: Not Responding's line at the next dusk, Bram's at the pile
    worldBeat({ written: (c) => c.story.lift.door }), // beta stage 08: shortcuts, the wall notes, the door tool, the sealed zone's ways in; 07's Write door
    setPiecesBeat(pieces), // S20: the maze's six set pieces (the spoken dev's test branch)
    ...makeLoopBeats(), // beta 15d: the ten things waking, the chase night's gates, the north gate's wheel, the mementos
    lostNameBeat(), // S23: the first name, and Kit's chalk to it
    memoriesBeat(), oldCampBeat(), truckBeat(),
    homeBeat(deep), climbBeat(),
    ...makeFeatBeats(),
  ];
}

export interface BeatsOut {
  cues: StoryCue[];
  uses: StoryUse[];
  stage: StageCall[];
  rules: StoryRules;
  hud: StoryHud;
  props: PropView[];
}

/**
 * Steps every beat with the same inputs and merges what they say. Rules: the slowest `pace` wins, `sprint`, `sleep` and
 * `lantern` need every beat's yes, and any beat can hold the night, hold the gates, make noise, arm the exit or raise the gun. Each
 * HUD field is the first beat's that is not null (the gun's only when one gives it), but the target: it goes with the objective, the target of the beat whose
 * objective shows, and with no objective it is the first beat's that gives one (left out when none does). Each person
 * is staged by the first beat that calls them.
 */
export function runBeats(beats: readonly Beat[], c: StoryCtx, inputs: readonly StoryInput[]): BeatsOut {
  const out: BeatsOut = { cues: [], uses: [], stage: [], rules: { ...FREE_RULES }, hud: { objective: null, meter: null, items: null }, props: [] };
  const staged = new Set<string>();
  let objectiveTarget: StoryTarget | null = null, freeTarget: StoryTarget | null = null;
  for (const beat of beats) {
    beat.step(c, inputs, out.cues);
    if (beat.uses) out.uses.push(...beat.uses(c));
    if (beat.props) out.props.push(...beat.props(c));
    for (const call of beat.stage?.(c) ?? []) {
      if (staged.has(call.id)) continue;
      staged.add(call.id);
      out.stage.push(call);
    }
    const r = beat.rules?.(c);
    if (r) {
      const rules = out.rules;
      if (r.pace !== undefined) rules.pace = Math.min(rules.pace, r.pace);
      if (r.sprint !== undefined) rules.sprint = rules.sprint && r.sprint;
      if (r.sleep !== undefined) rules.sleep = rules.sleep && r.sleep;
      if (r.lantern !== undefined) rules.lantern = rules.lantern && r.lantern;
      if (r.holdNight) rules.holdNight = true;
      if (r.gatesHeld) rules.gatesHeld = true;
      if (r.noisy) rules.noisy = true;
      if (r.exitLive) rules.exitLive = true;
      if (r.armed) rules.armed = true;
      if (r.perch) rules.perch = r.perch;
    if (r.top) rules.top = r.top;
    }
    const h = beat.hud?.(c);
    if (h) {
      const objective = h.objective ?? null;
      if (out.hud.objective === null && objective !== null) objectiveTarget = h.target ?? null;
      else if (objective === null) freeTarget ??= h.target ?? null;
      out.hud.objective ??= objective;
      out.hud.meter ??= h.meter ?? null;
      out.hud.items ??= h.items ?? null;
      if (h.mementoTarget) out.hud.mementoTarget = h.mementoTarget;
      if (h.testCount) out.hud.testCount = h.testCount;
      if (h.lost) out.hud.lost = h.lost;
      if (h.gun && !out.hud.gun) out.hud.gun = h.gun;
    }
  }
  const target = out.hud.objective !== null ? objectiveTarget : freeTarget;
  if (target) out.hud.target = target;
  return out;
}
