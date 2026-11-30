import { cellCenter } from '../../core/grid';
import { npcDef, type NpcId } from '../../people/cast';
import { isAlive } from '../../people/lives';
import { applyTrust, hasFlag, setFlag, trustLevel } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryTarget, StoryUse } from '../beat';
import { MEMORY_IDS, MEMORY_PEOPLE, askFlag, heldFlag, memoryId, mission, remembers, type MemoryId, type MemoryNpc } from '../ids';
import {
  GIVE_REACH, KEEPSAKE_PRIORITY, MEMORIES, TAKE_REACH, fragmentCell, landmarkOf, memoryDef, type MemoryDef,
} from '../memories';
import { REQUESTS_SHOWN } from '../missionBoard';
import { GRAPH, completeMission, missionStatus, openMissions } from '../missions';
import { aim, homeTarget, personTarget, targetSlot } from '../targets';
import { trustLow } from '../warnings';
import { featToast } from './feats';

// The memory missions (stage 5, spec 5.4, 6.2 and 9.6): a person asks after a talk, once you are a wayfinder; their
// keepsake lies in the maze near the landmark the card names; you pick it up with Use and give it to them with Use, and
// they remember. Tove's straight way, once she remembers, points the pin at the keepsake itself. Every name is done in
// the give that brings back the nineteenth. A pure step over the story's flags: `ask.<npc>` (they asked), `held.<npc>`
// (picked up) and `m.mem<npc>` (given back), so a reload puts back a keepsake picked up since the last save.

/** The trust level a person asks at: "Knows you". */
export const ASK_LEVEL = 1;

export const askToast = (name: string): string => `${name} asked for your help. It's on the board.`;
export const foundToast = (name: string, thing: string): string => `You found ${name}'s ${thing}. Take it back to the base.`;
export const rememberToast = (name: string, gain: string): string => `${name} remembers. ${gain}`;

type Flags = Readonly<Record<string, number>>;

const MEMORY_SET: ReadonlySet<NpcId> = new Set<NpcId>(MEMORY_PEOPLE);
const IS_MEMORY = new Map<string, MemoryDef>(MEMORIES.map((m) => [m.id, m]));
const NONE: readonly never[] = Object.freeze([]);

const nameOf = (npc: MemoryNpc): string => npcDef(npc).name;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Picked up and not yet given back. */
export function carried(flags: Flags, npc: MemoryNpc): boolean {
  return Object.hasOwn(flags, heldFlag(npc)) && !remembers(flags, npc);
}

/** Whether `npc`'s memory mission is open. */
const isOpen = (c: StoryCtx, npc: MemoryNpc): boolean =>
  hasFlag(c.people, askFlag(npc)) && missionStatus(memoryId(npc), c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';

/** How many request or memory missions are open: the board shows REQUESTS_SHOWN. */
function requestsOpen(c: StoryCtx): number {
  let n = 0;
  for (const id of openMissions(c.people.story.flags, c.tp.day, c.book ?? {})) {
    const kind = GRAPH.def(id).kind;
    if (kind === 'request' || kind === 'memory') n++;
  }
  return n;
}

/**
 * Whether `npc` would ask now (Decision 3): not asked yet, after the first run, alive, knowing you, Mend fences not up,
 * and room on the board for one more request card.
 */
export function canAsk(c: StoryCtx, npc: MemoryNpc): boolean {
  const p = c.people;
  return (
    !hasFlag(p, askFlag(npc)) &&
    hasFlag(p, mission('firstrun')) &&
    isAlive(p, npc) &&
    trustLevel(p.trust[npc]) >= ASK_LEVEL &&
    !trustLow(p) &&
    requestsOpen(c) < REQUESTS_SHOWN
  );
}

/** A keepsake lying in the maze: its cell centre. */
const fragmentAt = (c: StoryCtx, npc: MemoryNpc): { x: number; z: number } => cellCenter(fragmentCell(c.world, npc));

/** `npc` where they stand now, on stage, or null. */
const poseOf = (c: StoryCtx, npc: MemoryNpc): { x: number; z: number } | null =>
  c.poses.find((p) => p.id === npc && p.onStage) ?? null;

/** The keepsakes lying out: each open memory mission's, not yet picked up. */
function lyingOut(c: StoryCtx): MemoryDef[] {
  const flags = c.people.story.flags;
  return MEMORIES.filter((m) => isOpen(c, m.npc) && !carried(flags, m.npc));
}

function ask(c: StoryCtx, npc: MemoryNpc, out: StoryCue[]): void {
  if (!canAsk(c, npc)) return;
  const m = memoryDef(npc);
  setFlag(c.people, askFlag(npc), c.tp.day);
  out.push({ kind: 'say', who: npc, text: m.ask }, { kind: 'toast', text: askToast(nameOf(npc)) });
}

/** Picks up the nearest keepsake lying out within TAKE_REACH, if any. */
function take(c: StoryCtx, out: StoryCue[]): void {
  let best: MemoryDef | null = null, bestD = Infinity;
  for (const m of lyingOut(c)) {
    const d = dist(c.player, fragmentAt(c, m.npc));
    if (d <= TAKE_REACH && d < bestD) [best, bestD] = [m, d];
  }
  if (!best) return;
  setFlag(c.people, heldFlag(best.npc), c.tp.day);
  out.push({ kind: 'toast', text: foundToast(nameOf(best.npc), best.thing) });
}

/** Gives the nearest on-stage person within GIVE_REACH whose memory is carried theirs back; Every name with the nineteenth. */
function give(c: StoryCtx, out: StoryCue[]): void {
  const flags = c.people.story.flags, day = c.tp.day, book = c.book ?? {};
  let best: MemoryDef | null = null, bestD = Infinity;
  for (const m of MEMORIES) {
    if (!carried(flags, m.npc)) continue;
    const pose = poseOf(c, m.npc);
    if (!pose) continue;
    const d = dist(c.player, pose);
    if (d <= GIVE_REACH && d < bestD) [best, bestD] = [m, d];
  }
  if (!best || !completeMission(c.people, best.id, day, undefined, book)) return;
  applyTrust(c.people, best.npc, 'storyStep', day);
  out.push({ kind: 'say', who: best.npc, text: best.back }, { kind: 'toast', text: rememberToast(nameOf(best.npc), best.gain) });
  if (MEMORY_IDS.every((id) => hasFlag(c.people, mission(id))) && completeMission(c.people, 'everyname', day)) {
    out.push({ kind: 'toast', text: featToast(GRAPH.def('everyname').title) });
  }
}

/**
 * A person asks when a talk with them closes in ordinary play, and at no other close (BS-3: Rook's line stood over the
 * council's first words). Not at a talk that hands over to a scene: one filming or waiting as it closed (the input's
 * `scene`: a reply's own), or one an earlier beat cued in this very step (the council). Not at a talk the story itself
 * opened, a scene's own (`staged`: Rook's answer after the council, Ivo under the stone). Nothing is marked then, so
 * they ask at the next talk with them. Returns who the story has a talk open with after this step.
 */
function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[], staged: NpcId | null): NpcId | null {
  const intoScene = out.some((cue) => cue.kind === 'scene');
  for (const input of inputs) {
    if (input.kind === 'talkClosed') {
      if (input.npc === staged) staged = null;
      else if (!input.scene && !intoScene && MEMORY_SET.has(input.npc)) ask(c, input.npc as MemoryNpc, out);
    } else if (input.kind === 'use' && input.use === 'memoryTake') take(c, out);
    else if (input.kind === 'use' && input.use === 'memoryGive') give(c, out);
  }
  for (const cue of out) if (cue.kind === 'talk') staged = cue.npc;
  return staged;
}

function uses(c: StoryCtx): readonly StoryUse[] {
  let list: StoryUse[] | null = null;
  const flags = c.people.story.flags;
  for (const m of MEMORIES) {
    if (!isOpen(c, m.npc)) continue;
    if (carried(flags, m.npc)) {
      const pose = poseOf(c, m.npc);
      if (!pose) continue;
      const prompt = `Give ${nameOf(m.npc)} the ${m.thing}`;
      (list ??= []).push({ use: 'memoryGive', x: pose.x, z: pose.z, reach: GIVE_REACH, priority: KEEPSAKE_PRIORITY, prompt, verb: 'Give' });
    } else {
      const at = fragmentAt(c, m.npc);
      const prompt = `Pick up the ${m.thing}`;
      (list ??= []).push({ use: 'memoryTake', x: at.x, z: at.z, reach: TAKE_REACH, priority: KEEPSAKE_PRIORITY, prompt, verb: 'Pick up' });
    }
  }
  return list ?? NONE;
}

function props(c: StoryCtx): readonly PropView[] {
  let list: PropView[] | null = null;
  for (const m of lyingOut(c)) (list ??= []).push({ id: 'keepsake', key: m.npc, state: m.shape, ...fragmentAt(c, m.npc), yaw: 0 });
  return list ?? NONE;
}

/**
 * The pin's way (Decision 8), with no objective of its own (the card's shows): while carried, its owner in the Yard (or
 * from the maze the nearest gate); once Tove remembers, the keepsake itself; otherwise the landmark the card names.
 */
function hud(c: StoryCtx, slots: Map<MemoryId, StoryTarget>): Partial<StoryHud> {
  const pin = c.story.pin;
  const m = pin === null ? undefined : IS_MEMORY.get(pin);
  if (!m || !isOpen(c, m.npc)) return {};
  let slot = slots.get(m.id);
  if (!slot) slots.set(m.id, (slot = targetSlot(m.id)));
  const flags = c.people.story.flags;
  if (carried(flags, m.npc)) {
    const target = personTarget(c, m.npc, slot) ?? (c.player.inBase ? null : homeTarget(c.player.cell, slot));
    return target ? { target } : {};
  }
  if (remembers(flags, 'tove')) {
    const at = fragmentAt(c, m.npc);
    return { target: aim(slot, at.x, at.z, `${nameOf(m.npc)}'s ${m.thing}`) };
  }
  const { slot: lm, name } = landmarkOf(m);
  const mark = c.world.landmarks.find((l) => l.zone === m.zone && l.slot === lm);
  if (!mark) return {};
  const at = cellCenter(mark.cell);
  return { target: aim(slot, at.x, at.z, `the ${name}`) };
}

/** The memory missions, with a target of its own for each card the pin points at, made once at its first pin. */
export function memoriesBeat(): Beat {
  const slots = new Map<MemoryId, StoryTarget>();
  /** Who the story has opened a talk with (an earlier beat's `talk` cue), until that talk closes. Never in the save. */
  let staged: NpcId | null = null;
  return {
    id: 'memories',
    step(c, inputs, out) {
      staged = step(c, inputs, out, staged);
    },
    uses, props, hud: (c) => hud(c, slots),
  };
}
