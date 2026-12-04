import { hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryUse } from '../beat';
import { BOX_REACH, RULE_TOAST, boxSite } from '../box';
import { F, mission } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { propYawFromScene } from '../scene';
import { aim, targetSlot } from '../targets';

// The box (stage 6, spec 8): set the day you pass the trial, and opened with the other wayfinders once the exit is
// found. Two beats. `box.set` cues `boxSet`, the five keying its password, once the trial is passed and you have a name,
// whichever way it was passed (behind the welcome, behind `testPass`, or with no scene of the pass's own), and marks
// `box.set` when that ends, skipped or not. `box.open` offers "Open the box with the others" by the Chart House door
// while the `box` mission is open (the morning after `exit`), by day or dusk; the use plays `boxOpen`, the rule of
// twenty, and its end completes `box`. The gun goes back in the box until the exit night. A pure step over the flags.
// The box's prop is `box.open`'s alone, so it also draws the box the stolen-gun line leaves (stage 7): once `gunTaken`
// ends the lid stays up on an empty box, until the line's end reloads the dawn before or ends the run.

const SITE = boxSite();
const AT = SITE.at;
/** The box faces out of the Chart House, toward whoever stands at its spot: in the prop frame, as a scene would place it there. */
const PROP_YAW = propYawFromScene(SITE.spot.yaw);
const PROMPT = 'Open the box with the others';
const PRIORITY = 3;

/** The site a box scene is filmed at: its anchor is where you stand, facing the box. Made afresh for each cue. */
const site = () => ({ box: { ...SITE.spot } });

/**
 * The box set by the five the day you pass the trial. Read from the state, not from the pass's own scene: a newcomer
 * named early passes on `testPass` with no welcome, and a pass on the runner block alone plays nothing. The scene waits
 * its turn behind whatever the pass plays (the queue is first in, first out), and for the name, whose first letter is yours.
 */
function boxSetBeat(): Beat {
  /** `boxSet` is asked for, once. Kept here, never in the save: a reload builds new beats, and a box still not set is asked for again. */
  let cued = false;
  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    if (hasFlag(c.people, F.boxSet)) return;
    if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'boxSet')) setFlag(c.people, F.boxSet, c.tp.day);
    else if (!cued && c.story.name !== null && hasFlag(c.people, mission('test'))) {
      cued = true;
      out.push({ kind: 'scene', id: 'boxSet', site: site() });
    }
  }
  return { id: 'box.set', step };
}

const isOpen = (c: StoryCtx): boolean => missionStatus('box', c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';

/** The box opened once the door is found: its use, its scene, its prop and the guide's place. */
function boxOpenBeat(): Beat {
  /** From the use until `boxOpen` ends: the lid is up. */
  let opening = false;
  /**
   * The gun was taken with the right password (stage 7's `gunTaken` ended, skipped or not): the lid stays up, on an empty
   * box. The scene's own prop cue lifts it only while the scene plays. Kept here, never in the save: the line it starts
   * writes no save, and a reload builds new beats, with the box shut.
   */
  let emptied = false;
  const slot = targetSlot('box');
  const canOpen = (c: StoryCtx): boolean => !opening && c.tp.phase !== 'night' && isOpen(c);

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    for (const input of inputs) {
      if (input.kind === 'use' && input.use === 'openBox' && canOpen(c)) {
        opening = true;
        out.push({ kind: 'scene', id: 'boxOpen', site: site() });
      } else if (input.kind === 'sceneDone' && input.id === 'boxOpen') {
        opening = false;
        if (isOpen(c) && completeMission(c.people, 'box', c.tp.day, undefined, c.book ?? {})) out.push({ kind: 'toast', text: RULE_TOAST });
      } else if (input.kind === 'sceneDone' && input.id === 'gunTaken') emptied = true;
    }
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    return canOpen(c) ? [{ use: 'openBox', x: AT.x, z: AT.z, reach: BOX_REACH, priority: PRIORITY, prompt: PROMPT, verb: 'Open' }] : [];
  }

  /** Beta stage 10: the delete tool taken (beats/gunBox), the lid stays up on the empty box for the run. */
  function props(c: StoryCtx): readonly PropView[] {
    return [{ id: 'box', state: opening || emptied || c.story.tool.taken ? 'open' : 'shut', x: AT.x, z: AT.z, yaw: PROP_YAW }];
  }

  function hud(c: StoryCtx): Partial<StoryHud> {
    return isOpen(c) ? { target: aim(slot, AT.x, AT.z, 'The box') } : {};
  }

  return { id: 'box.open', step, uses, props, hud };
}

export function makeBoxBeats(): Beat[] {
  return [boxSetBeat(), boxOpenBeat()];
}
