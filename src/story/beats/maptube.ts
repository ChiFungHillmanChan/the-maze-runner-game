import { cellCenter } from '../../core/grid';
import { isAlive } from '../../people/lives';
import { placeSpot, type Spot } from '../../people/places';
import { hasFlag } from '../../people/state';
import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryTarget, StoryUse } from '../beat';
import { F } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { cellsOut } from '../sites';
import { aim, personTarget, targetSlot } from '../targets';
import { CACHE_PRIORITY } from './rescue';

// Ivo hurt, and his map tube (spec 7.1, 9.5): Ivo never dies. When the rescue goes wrong (lost or left) he gets himself
// to a gate in the night and is found there at dawn, badly hurt, and lies at the healer's the day after. His map tube
// lies where he spent the night (beats/rescue puts it in `story.tube`): from the morning after, the mission `maptube`
// asks the player to fetch it by day and give it to Pell, who reads it overnight; her forecast comes the morning after
// (people/runner pellForecastDue). A pure step over `story.tube` and the story's flags.

/** How near (m) the tube's cell centre the player must stand to pick it up. */
export const TUBE_REACH = 1.6;
/** How near (m) Pell the player must stand to give it to her. */
export const GIVE_REACH = 2.2;
/** Where a tube nothing else placed lies (an old save, a chapter start): this many path steps out from the east gate. */
export const TUBE_STEPS = [10, 14] as const;

export const IVO_FOUND = "At dawn the wayfinders found Ivo at his gate, badly hurt. Juno has him at the healer's.";
export const TUBE_TAKEN = "You have Ivo's map tube. Take it to Pell at the Chart House.";
export const PELL_TUBE = "Ivo's marks. Leave it with me tonight, and come to the Chart House in the morning. We'll read it together.";

/** Ivo's bed at the healer's: its third spot. */
const HEALER_SLOT = 2;
let healerBed: Spot | null = null;
const bed = (): Spot => (healerBed ??= placeSpot('healer', HEALER_SLOT));

const isOpen = (c: StoryCtx): boolean => missionStatus('maptube', c.people.story.flags, c.tp.day) === 'open';

/** The day of Ivo's night out, when it ended with him hurt, or null. */
const hurtOn = (c: StoryCtx): number | null => (hasFlag(c.people, F.hurt) ? c.people.story.flags[F.hurt] : null);

/** Pell where she stands now, on stage. */
const pellPose = (c: StoryCtx): { x: number; z: number } | null => c.poses.find((p) => p.id === 'pell' && p.onStage) ?? null;

function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
  const hurt = hurtOn(c);
  for (const input of inputs) {
    if (input.kind === 'dawn' && hurt !== null && input.cycle === hurt) out.push({ kind: 'toast', text: IVO_FOUND });
    else if (input.kind === 'use' && input.use === 'tubeTake') take(c, out);
    else if (input.kind === 'use' && input.use === 'tubeGive') give(c, out);
  }
  // A mission open with no tube in the world (an old save, a chapter start): it lies out past the east gate.
  if (c.story.tube === null && isOpen(c)) {
    const cell = cellsOut(c.world, c.walls, 'E', TUBE_STEPS, c.seed, 'tube');
    if (cell !== null) c.story.tube = { cell, carried: false };
  }
}

function take(c: StoryCtx, out: StoryCue[]): void {
  const tube = c.story.tube;
  if (!tube || tube.carried || !isOpen(c)) return;
  tube.carried = true;
  out.push({ kind: 'toast', text: TUBE_TAKEN });
}

function give(c: StoryCtx, out: StoryCue[]): void {
  if (!c.story.tube?.carried) return;
  if (!completeMission(c.people, 'maptube', c.tp.day)) return;
  c.story.tube = null;
  out.push({ kind: 'say', who: 'pell', text: PELL_TUBE });
}

function uses(c: StoryCtx): readonly StoryUse[] {
  const tube = c.story.tube;
  if (!tube) return [];
  if (tube.carried) {
    const pell = pellPose(c);
    return pell
      ? [{ use: 'tubeGive', x: pell.x, z: pell.z, reach: GIVE_REACH, priority: CACHE_PRIORITY, prompt: "Give Pell Ivo's map tube", verb: 'Give' }]
      : [];
  }
  if (!isOpen(c)) return [];
  const at = cellCenter(tube.cell);
  return [{ use: 'tubeTake', x: at.x, z: at.z, reach: TUBE_REACH, priority: CACHE_PRIORITY, prompt: "Pick up Ivo's map tube", verb: 'Pick up' }];
}

/** The day after his night out, Ivo lies at the healer's. */
function stage(c: StoryCtx): readonly StageCall[] {
  const hurt = hurtOn(c);
  if (hurt === null || c.tp.day !== hurt + 1 || !isAlive(c.people, 'ivo')) return [];
  return [{ id: 'ivo', role: { kind: 'hold', spot: bed(), motion: 'lie' } }];
}

function props(c: StoryCtx): readonly PropView[] {
  const tube = c.story.tube;
  if (!tube || tube.carried) return [];
  return [{ id: 'tube', state: 'lying', ...cellCenter(tube.cell), yaw: 0 }];
}

/** The guide's place, with no objective of its own (the mission's shows): the tube while it lies out, then Pell. */
function hud(c: StoryCtx, slot: StoryTarget): Partial<StoryHud> {
  const tube = c.story.tube;
  if (!tube) return {};
  if (tube.carried) return { target: personTarget(c, 'pell', slot) };
  if (!isOpen(c)) return {};
  const at = cellCenter(tube.cell);
  return { target: aim(slot, at.x, at.z, "Ivo's map tube") };
}

/** Ivo's map tube, with a target of its own for the guide, made once with it. */
export function maptubeBeat(): Beat {
  const slot = targetSlot('maptube');
  return { id: 'maptube', step, uses, stage, props, hud: (c) => hud(c, slot) };
}
