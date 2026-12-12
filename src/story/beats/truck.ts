import { listOf, tr } from '../../core/i18n';
import { cellCenter } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { FIT_POINT, TRUCK_HOME } from '../../core/truck';
import { applyTrust, hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryTarget, StoryUse } from '../beat';
import { mission } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { aim, targetSlot } from '../targets';
import {
  FIT_REACH, PARTS, PART_PLACE, PART_PRIORITY, PART_REACH, fittedPart, haulDusk, haulPlace, haulStep, heldPart, partCell,
  type HaulStep, type PartId,
} from '../truck';

// The old truck's fix mission (stage 9): from the morning after Lio remembers, a wheel lies near zone E's dead tree and
// a battery near zone C's collapsed arch. You pick each up with Use and fit it at her open bonnet with Use; with both in,
// the mission is done, and Lio and Ewan have her running by the next morning. A pure step over the story's flags:
// `held.<part>` (carried), `part.<part>` (fitted) and `m.truck`, so a reload puts back a part picked up since the save.
// Her job, the wreck's haul (SP-7, story/truck), has two things here: the mark at dusk that the crates came in by hand,
// and the pinned card's place (haulTarget). Its two Uses are the truck's own (game/truck), since only she knows where
// she stands.

export const PART_TAKEN: Readonly<Record<PartId, string>> = Object.freeze({
  wheel: 'You have the wheel. Take it to the truck by the workshop.',
  battery: 'You have the battery. Take it to the truck by the workshop.',
});
export const PART_FITTED: Readonly<Record<PartId, string>> = Object.freeze({
  wheel: 'You fit the wheel. Now the battery.',
  battery: 'You fit the battery. Now the wheel.',
});
export const TRUCK_DONE = "That's both parts. Lio and Ewan will have the truck running by morning.";
export const TRUCK_RUNNING = 'Lio and Ewan have the old truck running. Ask Lio to take you for a drive.';
/** What the pin calls the haul's two places. */
export const HAUL_LABEL: Readonly<Record<HaulStep, string>> = Object.freeze({ load: "the wreck's crates", unload: 'the store' });

/**
 * Where the haul's card leads when pinned, written into `out`: the crates until they are loaded, then the store; null
 * with nothing to haul. It is the pin's own place (game/story's pinAt) and not the story's HUD target, which is the
 * objective's while one is up (NG-8): so the arrow never goes to Lio, whom the card names, and no other mission's
 * objective takes it.
 */
export function haulTarget(c: Pick<StoryCtx, 'people' | 'tp'>, out: StoryTarget): StoryTarget | null {
  const next = haulStep(c.people, c.tp);
  if (next === null) return null;
  const at = haulPlace(next);
  return aim(out, at.x, at.z, HAUL_LABEL[next]);
}

const TRUCK_FLAG = mission('truck');
/** A take or a fit reaches this far past its use's reach. */
const SLACK = 0.5;
const NONE: readonly never[] = Object.freeze([]);

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const isOpen = (c: StoryCtx, id: 'truck' | 'drivelesson'): boolean =>
  missionStatus(id, c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';
const held = (c: StoryCtx, p: PartId): boolean => hasFlag(c.people, heldPart(p));
const fitted = (c: StoryCtx, p: PartId): boolean => hasFlag(c.people, fittedPart(p));
/** Neither picked up nor fitted: lying where it lies. */
const lying = (c: StoryCtx, p: PartId): boolean => !held(c, p) && !fitted(c, p);
const partAt = (c: StoryCtx, p: PartId): { x: number; z: number } => cellCenter(partCell(c.world, p));

/** Picks up the nearest part lying within reach, if any. */
function take(c: StoryCtx, out: StoryCue[]): void {
  let best: PartId | null = null, bestD = Infinity;
  for (const p of PARTS) {
    if (!lying(c, p)) continue;
    const d = dist(c.player, partAt(c, p));
    if (d <= PART_REACH + SLACK && d < bestD) [best, bestD] = [p, d];
  }
  if (best === null) return;
  setFlag(c.people, heldPart(best), c.tp.day);
  out.push({ kind: 'toast', text: PART_TAKEN[best] });
}

/** Fits every part carried; with both in, the mission is done and Lio and Ewan gain a story step. */
function fit(c: StoryCtx, out: StoryCue[]): void {
  const carried = PARTS.filter((p) => held(c, p));
  if (carried.length === 0 || dist(c.player, FIT_POINT) > FIT_REACH + SLACK) return;
  const day = c.tp.day, flags = c.people.story.flags;
  for (const p of carried) {
    delete flags[heldPart(p)];
    setFlag(c.people, fittedPart(p), day);
  }
  if (!PARTS.every((p) => fitted(c, p))) {
    out.push({ kind: 'toast', text: PART_FITTED[carried[carried.length - 1]!] });
    return;
  }
  if (!completeMission(c.people, 'truck', day, undefined, c.book ?? {})) return;
  applyTrust(c.people, 'lio', 'storyStep', day);
  applyTrust(c.people, 'ewan', 'storyStep', day);
  out.push({ kind: 'toast', text: TRUCK_DONE });
}

function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
  haulDusk(c.people, c.tp);
  for (const input of inputs) {
    if (input.kind === 'dawn') {
      const flags = c.people.story.flags;
      if (Object.hasOwn(flags, TRUCK_FLAG) && flags[TRUCK_FLAG] === input.cycle) out.push({ kind: 'toast', text: TRUCK_RUNNING });
    } else if (input.kind === 'use' && (input.use === 'partTake' || input.use === 'partFit') && isOpen(c, 'truck')) {
      if (input.use === 'partTake') take(c, out);
      else fit(c, out);
    }
  }
}

/** A part as a prompt names it. */
const PART_NAME: Readonly<Record<PartId, string>> = { wheel: 'the wheel', battery: 'the battery' };

/** The parts are named in the language on before listOf joins them in it, so the list is that language's throughout. */
function fitPrompt(carried: readonly PartId[]): string {
  return `Fit ${listOf(carried.map((p) => tr(PART_NAME[p])))} to the truck`;
}

function uses(c: StoryCtx): readonly StoryUse[] {
  if (!isOpen(c, 'truck')) return NONE;
  const list: StoryUse[] = [];
  for (const p of PARTS) {
    if (!lying(c, p)) continue;
    const at = partAt(c, p);
    list.push({ use: 'partTake', x: at.x, z: at.z, reach: PART_REACH, priority: PART_PRIORITY, prompt: `Pick up ${PART_NAME[p]}`, verb: 'Pick up' });
  }
  const carried = PARTS.filter((p) => held(c, p));
  if (carried.length > 0) {
    list.push({
      use: 'partFit', x: FIT_POINT.x, z: FIT_POINT.z, reach: FIT_REACH, priority: PART_PRIORITY, prompt: fitPrompt(carried), verb: 'Fit',
    });
  }
  return list;
}

function props(c: StoryCtx): readonly PropView[] {
  if (!isOpen(c, 'truck')) return NONE;
  let list: PropView[] | null = null;
  for (const p of PARTS) if (lying(c, p)) (list ??= []).push({ id: 'part', key: p, state: p, ...partAt(c, p), yaw: 0 });
  return list ?? NONE;
}

/**
 * The guide's place when the truck or the lesson is pinned, with no objective of its own (the card's shows): carrying a
 * part, the truck; otherwise the landmark of the first part still lying out. For the lesson, the truck in her bay.
 */
function hud(c: StoryCtx, fix: StoryTarget, lesson: StoryTarget): Partial<StoryHud> {
  const pin = c.story.pin;
  if (pin === 'drivelesson' && isOpen(c, 'drivelesson')) return { target: aim(lesson, TRUCK_HOME.x, TRUCK_HOME.z, 'the truck') };
  if (pin !== 'truck' || !isOpen(c, 'truck')) return {};
  if (PARTS.some((p) => held(c, p))) return { target: aim(fix, FIT_POINT.x, FIT_POINT.z, 'the truck') };
  const next = PARTS.find((p) => lying(c, p));
  if (next === undefined) return {};
  const { zone, slot } = PART_PLACE[next];
  const mark = c.world.landmarks.find((l) => l.zone === zone && l.slot === slot);
  if (!mark) return {};
  const at = cellCenter(mark.cell);
  return { target: aim(fix, at.x, at.z, `the ${SECTORS[zone]!.landmarks[slot]!.name}`) };
}

/** The fix mission, with a target of its own for each of its two cards, made once with it. */
export function truckBeat(): Beat {
  const fix = targetSlot('truck'), lesson = targetSlot('drivelesson');
  return { id: 'truck', step, uses, props, hud: (c) => hud(c, fix, lesson) };
}
