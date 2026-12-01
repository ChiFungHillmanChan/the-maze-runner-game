import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryTarget, StoryUse } from '../beat';
import { FREE_RULES } from '../beat';
import { newDeep } from '../deep';
import { makeAct1Beats } from './act1';
import { makeBoxBeats } from './box';
import { burrowBeat } from './burrow';
import { climbBeat } from './climb';
import { countBeat } from './count';
import { makeCouncilBeats } from './council';
import { makeExitBeats } from './exit';
import { makeFeatBeats } from './feats';
import { falseNameBeat } from './falseName';
import { makeFireBeats } from './fire';
import { giveBackBeat } from './giveBack';
import { gunBoxBeat } from './gunBox';
import { gunLineBeat } from './gunLine';
import { homeBeat } from './home';
import { twentyFirstBeat } from './husks';
import { maptubeBeat } from './maptube';
import { memoriesBeat } from './memories';
import { newcomersBeat } from './newcomers';
import { oldCampBeat } from './oldcamp';
import { makeOpeningBeats } from './opening';
import { makeRescueBeats } from './rescue';
import { restBeat } from './rest';
import { makeRootBeats } from './roots';
import { sapBeat } from './sap';
import { truckBeat } from './truck';
import { makeWhisperBeats } from './whisper';

/**
 * Every beat of the story, in the order they are stepped. The stolen-gun line comes first (stage 7), so its staging (Ivo
 * held, then hidden) and its HUD win over every other beat's; the feats come last, to see what every other beat did, but
 * for `rest` (stage 10), which reads the feats' `outRow`. The deep's beats (stage 10) share one DeepState, and the
 * burrow reads the gun line as it stands. So does the exit night, which never starts once the gun is stolen, and the dusk
 * count, which is not said then, and its twenty-first, who does not come; and Hollis, who is not asked along then.
 */
export function makeBeats(): Beat[] {
  const deep = newDeep();
  const gun = gunLineBeat(deep);
  return [
    gun, gunBoxBeat(), falseNameBeat(),
    ...makeOpeningBeats(), ...makeAct1Beats(), ...makeRescueBeats(), maptubeBeat(), newcomersBeat(),
    countBeat(() => gun.line() !== null), twentyFirstBeat(() => gun.line() !== null), ...makeWhisperBeats(),
    ...makeFireBeats(), ...makeRootBeats(), ...makeBoxBeats(), ...makeCouncilBeats(), ...makeExitBeats(() => gun.line() !== null),
    memoriesBeat(), oldCampBeat(), truckBeat(),
    homeBeat(deep), burrowBeat(deep, () => gun.line()), climbBeat(), sapBeat(), giveBackBeat(deep, () => gun.line() !== null),
    ...makeFeatBeats(), restBeat(),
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
    }
    const h = beat.hud?.(c);
    if (h) {
      const objective = h.objective ?? null;
      if (out.hud.objective === null && objective !== null) objectiveTarget = h.target ?? null;
      else if (objective === null) freeTarget ??= h.target ?? null;
      out.hud.objective ??= objective;
      out.hud.meter ??= h.meter ?? null;
      out.hud.items ??= h.items ?? null;
      if (h.gun && !out.hud.gun) out.hud.gun = h.gun;
    }
  }
  const target = out.hud.objective !== null ? objectiveTarget : freeTarget;
  if (target) out.hud.target = target;
  return out;
}
