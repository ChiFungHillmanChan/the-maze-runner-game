import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import { FREE_RULES } from '../beat';
import { makeAct1Beats } from './act1';
import { makeFinalBeats } from './final';
import { makeFireBeats } from './fire';
import { makeOpeningBeats } from './opening';
import { makeRescueBeats } from './rescue';
import { makeWhisperBeats } from './whisper';

/** Every beat of the story, in the order they are stepped. */
export function makeBeats(): Beat[] {
  return [
    ...makeOpeningBeats(), ...makeAct1Beats(), ...makeRescueBeats(), ...makeWhisperBeats(), ...makeFireBeats(), ...makeFinalBeats(),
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
 * Steps every beat with the same inputs and merges what they say. Rules: the slowest `pace` wins, `sprint` and `sleep`
 * need every beat's yes, and any beat can hold the night, hold the gates, make noise or arm the exit. Each HUD field
 * is the first beat's that is not null. Each person is staged by the first beat that calls them.
 */
export function runBeats(beats: readonly Beat[], c: StoryCtx, inputs: readonly StoryInput[]): BeatsOut {
  const out: BeatsOut = { cues: [], uses: [], stage: [], rules: { ...FREE_RULES }, hud: { objective: null, meter: null, items: null }, props: [] };
  const staged = new Set<string>();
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
      if (r.holdNight) rules.holdNight = true;
      if (r.gatesHeld) rules.gatesHeld = true;
      if (r.noisy) rules.noisy = true;
      if (r.exitLive) rules.exitLive = true;
    }
    const h = beat.hud?.(c);
    if (h) {
      out.hud.objective ??= h.objective ?? null;
      out.hud.meter ??= h.meter ?? null;
      out.hud.items ??= h.items ?? null;
    }
  }
  return out;
}
