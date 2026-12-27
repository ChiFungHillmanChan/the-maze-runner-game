import type { Beat, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import { BOX_REACH, boxSite } from '../box';
import { boxState, keyCode, lockBox, takeTool } from '../deleteTool';
import { TOOL_UI } from '../script/s18tools';

// The delete tool's box (beta spec §10.6; beta stage 10): the box by the Chart House door, from day 1. Use keys a
// password into it (the keypad, four letters). The board says MICO; the box opens to LICO (Mara was Lena in v0.1): the
// tool is taken with its twenty shots, and the lid stays up on the empty box (beats/box draws it from the tool). Any
// other code, MICO too, plays the build's caught line as the dev's (S18 box.wrong) and locks the box till tomorrow; a
// Use on it then only says so, and so it does at night (the base's own rule: it opens by day). The word on the screen
// comes with every wrong code: the dev's line is said once a game, and a second code got no answer at all, as did every
// E at night (blind play, round 6). Not in a talk. The tool is the story block's (story/deleteTool), which a rollback keeps.

const PRIORITY = 2;

export function gunBoxBeat(): Beat {
  /** The keypad is up, waiting for its answer. Not saved: a reload builds new beats, with the pad shut. */
  let asked = false;

  const offered = (c: StoryCtx): boolean =>
    !asked && c.talking === null && boxState(c.story.tool, c.tp.day) !== 'taken';

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    const tool = c.story.tool, day = c.tp.day;
    for (const input of inputs) {
      if (input.kind === 'use' && input.use === 'keyBox') {
        if (!offered(c)) continue;
        if (c.tp.phase === 'night' || boxState(tool, day) === 'locked') {
          out.push({ kind: 'toast', text: TOOL_UI.locked });
          continue;
        }
        asked = true;
        out.push({ kind: 'keypad' });
      } else if (input.kind === 'keyed') {
        if (!asked) continue;
        asked = false;
        if (input.code === null) continue;
        if (keyCode(input.code) === 'right') {
          takeTool(tool);
          out.push({ kind: 'sound', id: 'chains', at: boxSite().at });
        } else {
          lockBox(tool, day);
          out.push({ kind: 'say', who: 'dev', id: 'box.wrong', text: TOOL_UI.wrong }, { kind: 'toast', text: TOOL_UI.locked });
        }
      }
    }
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    if (!offered(c)) return [];
    const { at } = boxSite();
    return [{ use: 'keyBox', x: at.x, z: at.z, reach: BOX_REACH, priority: PRIORITY, prompt: TOOL_UI.key.prompt, verb: TOOL_UI.key.verb }];
  }

  return { id: 'gun.box', step, uses };
}
