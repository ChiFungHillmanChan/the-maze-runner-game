import { hasFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import { learnedFlag, sourceOwner } from '../huskNames';
import { isRaised, ladderStep } from '../ladder';
import { KEEPSAKE_PRIORITY } from '../memories';
import { S18W } from '../script/s18w';
import { NOTE_REACH, noteY, wallNotes, type WallNote } from '../wallNotes';

// The three wall-top name notes (beta 15e, spec §8.5): each lies on its wall's top (story/wallNotes). Standing on that top
// (stage 05's climb keeps where you are up: story.climb.up), "Read the note" toasts its S11 words and, while the name is
// not learned this run, cues `learn` with its source (HuskSystem: the run's flag, the names book, the toast). Pure.

/** Two heights this near are one top. */
const LEVEL = 0.05;

const raisedNow = (c: StoryCtx): boolean => isRaised(ladderStep(c.dev));

/** The note whose top you stand on, within NOTE_REACH of it, or null (on the ground, on another top). */
function onNote(c: StoryCtx): WallNote | null {
  const up = c.story.climb.up;
  if (!up) return null;
  const raised = raisedNow(c);
  let best: WallNote | null = null, bestD = NOTE_REACH;
  for (const n of wallNotes(c.world)) {
    const d = Math.hypot(n.x - c.player.x, n.z - c.player.z);
    if (d <= bestD && Math.abs(up.y - noteY(n, raised)) < LEVEL) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

function uses(c: StoryCtx): readonly StoryUse[] {
  const n = onNote(c);
  return n ? [{ use: 'wallNote', x: n.x, z: n.z, reach: NOTE_REACH, priority: KEEPSAKE_PRIORITY, prompt: S18W['world.read'], verb: S18W['world.read.verb'] }] : [];
}

function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
  for (const input of inputs) {
    if (input.kind !== 'use' || input.use !== 'wallNote') continue;
    const n = onNote(c);
    if (!n) continue;
    out.push({ kind: 'toast', text: n.text });
    if (!hasFlag(c.people, learnedFlag(sourceOwner(n.source)))) out.push({ kind: 'learn', source: n.source });
  }
}

function props(c: StoryCtx): readonly PropView[] {
  const raised = raisedNow(c);
  return wallNotes(c.world).map((n) => ({ id: 'wallNote', key: `wallNote.${n.source}`, state: 'lying', x: n.x, z: n.z, y: noteY(n, raised), yaw: n.yaw }));
}

/** The wall-top name notes. */
export function wallNotesBeat(): Beat {
  return { id: 'wallNotes', step, uses, props };
}
