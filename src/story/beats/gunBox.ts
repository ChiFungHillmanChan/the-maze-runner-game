import type { Beat, SceneSite, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import { BOX_REACH, boxSite } from '../box';
import { KEY_PROMPT, KEY_VERB, SHUT_TOAST, keyResult, keypadOffered } from '../keypad';
import { cleanName, suggestName } from '../names';

// The box's keypad (stage 7, spec 8): once the box is set you can key a password into it, by day, dusk or dawn, until
// the exit night. The password the base knows is wrong, so keying it plays `wrongCode` (your own words, the bell, Ivo
// and Mara), and that scene's end, skipped or not, is ending 9. The true one plays `gunTaken`: the box opens and Ivo
// comes, which the gun line's beat takes on from. Anything else leaves the box shut and costs nothing. The endings book
// is never read here: the right password works on a first play. No props: stage 6's box beat draws the box.
// Nobody keys the box unnamed (SL-10): the password's first letter is your own, so a save with no name yet (an old one
// that reached the box before its owed name was asked) is asked for it first, as the trial asks, and keys after.

const PRIORITY = 2;

/** The site both scenes are filmed at: the `box` anchor is where you stand to use it, facing it. Made afresh for each cue. */
const site = (): SceneSite => ({ box: boxSite().spot });

export function gunBoxBeat(): Beat {
  /** The keypad is up, or the name it waits on is being asked. */
  let asked = false;
  /** The name is being asked before the keypad comes up. */
  let naming = false;
  /** The gun is out this session. It never goes back: a reload builds new beats. */
  let taken = false;
  /** The known password was keyed: ending 9 follows, so the box is not keyed again. */
  let caught = false;

  const offered = (c: StoryCtx): boolean => !asked && !taken && !caught && keypadOffered(c);

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    for (const input of inputs) {
      if (input.kind === 'use' && input.use === 'keyBox') {
        if (!offered(c)) continue;
        asked = true;
        naming = c.story.name === null;
        out.push(naming ? { kind: 'nameEntry', suggestion: suggestName(c.seed) } : { kind: 'keypad' });
      } else if (input.kind === 'named') {
        // The name beat takes the name itself, later in this frame; the keypad's answer comes after it.
        if (!naming) continue;
        naming = cleanName(input.name) === null;
        out.push(naming ? { kind: 'nameEntry', suggestion: suggestName(c.seed) } : { kind: 'keypad' });
      } else if (input.kind === 'keyed') {
        if (!asked || naming) continue;
        asked = false;
        if (input.code === null) continue;
        const result = keyResult(input.code, c.story.name);
        if (result === 'known') {
          caught = true;
          out.push({ kind: 'scene', id: 'wrongCode', site: site() });
        } else if (result === 'right') {
          taken = true;
          out.push({ kind: 'scene', id: 'gunTaken', site: site() });
        } else out.push({ kind: 'toast', text: SHUT_TOAST });
      } else if (input.kind === 'sceneDone' && input.id === 'wrongCode') out.push({ kind: 'ending', n: 9 });
    }
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    if (!offered(c)) return [];
    const { at } = boxSite();
    return [{ use: 'keyBox', x: at.x, z: at.z, reach: BOX_REACH, priority: PRIORITY, prompt: KEY_PROMPT, verb: KEY_VERB }];
  }

  return { id: 'gun.box', step, uses };
}
