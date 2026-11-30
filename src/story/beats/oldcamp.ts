import { cellCenter } from '../../core/grid';
import { hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryTarget, StoryUse } from '../beat';
import { hasEnding } from '../book';
import { heldFlag } from '../ids';
import { GIVE_REACH, KEEPSAKE_PRIORITY, OLD_CAMP, TAKE_REACH, fragmentCell } from '../memories';
import { completeMission, missionStatus } from '../missions';
import { aim, homeTarget, personTarget, targetSlot } from '../targets';

// Hollis's old camp (stage 5, spec 10.3): once Hollis has his memory back he remembers a camp against the outer wall of
// zone F. From the morning after, the mission `oldcamp` asks the player to fetch the bundle he left there and give it
// to him: he knows the knot, and that is ending 12. Ending 12 is ordinary, so play goes on from the dawn before, and the
// endings book carries what he remembered: with 12 in the book, `oldcamp` completes by itself on the step it opens,
// with no prop, use or cue, in this game and every later one. A pure step over the story's flags and the book.

export const CAMP_TOAST = 'You found an oilskin bundle at the old camp. Take it back to the base.';
export const HOLLIS_KNOT = "I tied this knot. I know I did. And I know what's in it.";

const HELD = heldFlag('oldcamp');
const TAKE_PROMPT = `Pick up the ${OLD_CAMP.thing}`;
const GIVE_PROMPT = `Give Hollis the ${OLD_CAMP.thing}`;

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const isOpen = (c: StoryCtx): boolean => missionStatus('oldcamp', c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';
const inBook = (c: StoryCtx): boolean => hasEnding(c.book ?? {}, 12);
/** The bundle's place: the camp's cell centre. */
const campAt = (c: StoryCtx): { x: number; z: number } => cellCenter(fragmentCell(c.world, 'oldcamp'));
/** Hollis where he stands now, on stage. */
const hollisPose = (c: StoryCtx): { x: number; z: number } | null => c.poses.find((p) => p.id === 'hollis' && p.onStage) ?? null;

function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
  if (!isOpen(c)) return;
  // The book carries it: he already remembered, in this game or an earlier one.
  if (inBook(c)) {
    completeMission(c.people, 'oldcamp', c.tp.day, undefined, c.book ?? {});
    return;
  }
  for (const input of inputs) {
    if (input.kind !== 'use') continue;
    if (input.use === 'campTake') take(c, out);
    else if (input.use === 'campGive') give(c, out);
  }
}

function take(c: StoryCtx, out: StoryCue[]): void {
  if (hasFlag(c.people, HELD) || dist(c.player, campAt(c)) > TAKE_REACH) return;
  setFlag(c.people, HELD, c.tp.day);
  out.push({ kind: 'toast', text: CAMP_TOAST });
}

function give(c: StoryCtx, out: StoryCue[]): void {
  if (!hasFlag(c.people, HELD)) return;
  const hollis = hollisPose(c);
  if (!hollis || dist(c.player, hollis) > GIVE_REACH) return;
  if (!completeMission(c.people, 'oldcamp', c.tp.day, undefined, c.book ?? {})) return;
  out.push({ kind: 'say', who: 'hollis', text: HOLLIS_KNOT });
  out.push({ kind: 'ending', n: 12 });
}

/** Whether the bundle is out to be found or carried now: the mission open, and not carried by the book. */
const live = (c: StoryCtx): boolean => isOpen(c) && !inBook(c);

function uses(c: StoryCtx): readonly StoryUse[] {
  if (!live(c)) return [];
  if (hasFlag(c.people, HELD)) {
    const hollis = hollisPose(c);
    return hollis
      ? [{ use: 'campGive', x: hollis.x, z: hollis.z, reach: GIVE_REACH, priority: KEEPSAKE_PRIORITY, prompt: GIVE_PROMPT, verb: 'Give' }]
      : [];
  }
  const at = campAt(c);
  return [{ use: 'campTake', x: at.x, z: at.z, reach: TAKE_REACH, priority: KEEPSAKE_PRIORITY, prompt: TAKE_PROMPT, verb: 'Pick up' }];
}

function props(c: StoryCtx): readonly PropView[] {
  if (!live(c) || hasFlag(c.people, HELD)) return [];
  const at = campAt(c);
  return [{ id: 'keepsake', key: 'oldcamp', state: OLD_CAMP.shape, x: at.x, z: at.z, yaw: 0 }];
}

/** The guide's place when the old camp is pinned, with no objective of its own: the camp, then Hollis (or the way home). */
function hud(c: StoryCtx, slot: StoryTarget): Partial<StoryHud> {
  if (c.story.pin !== 'oldcamp' || !live(c)) return {};
  if (hasFlag(c.people, HELD)) return { target: personTarget(c, 'hollis', slot) ?? homeTarget(c.player.cell, slot) };
  const at = campAt(c);
  return { target: aim(slot, at.x, at.z, 'the old camp') };
}

/** Hollis's old camp, with a target of its own for the guide, made once with it. */
export function oldCampBeat(): Beat {
  const slot = targetSlot('oldcamp');
  return { id: 'oldcamp', step, uses, props, hud: (c) => hud(c, slot) };
}
