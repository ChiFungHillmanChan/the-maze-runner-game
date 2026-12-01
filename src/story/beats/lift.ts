import type { TimePoint } from '../../core/clock';
import { BASE_PROPS, TREES } from '../../core/baseLayout';
import { FELL_ORDER } from '../../people/duties';
import { ownerOf, rescuedFlag, type HuskOwner } from '../../people/husks';
import { isAlive } from '../../people/lives';
import { freeSlot, onRoster, rosterOf } from '../../people/roster';
import { MAX_STORE, applyTrust, hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, Pt, StoryCtx, StoryCue, StoryHud, StoryInput, StoryUse } from '../beat';
import { BOTTOM } from '../cutBeds';
import { isBelow } from '../burrow';
import {
  LIFT, LIFT_OUT, LIFT_SPOT, CHAIN_AT, LOGS_A_TREE, axeCuts, buttonHere, doorOpen, glassWhole, heldAxe, inCarBottom, inCarTop, send,
  spawn, stepMotion, tripsDue, type Arrival, type LiftAt, type LiftRun,
} from '../lift';
import { HUD_AXE, LIFT_TOAST, LIFT_UI, type LiftPromptId } from '../script/s18lift';
import { S9 } from '../script/s9';

// The lift above ground (beta spec §8.1–§8.3, §8.6): Bram's axe at the woodpile and Cass's fire axe in the cookhouse's
// case, the chain on the lift's door, the button inside, the car's trips, and the rescue at the top. The car's motion
// and the ride are the session's (LiftRun, shared with `_cut/`'s beat and the game); what the player changed rides on
// the story block (story.lift). Pure.
//  - The axes are invisible to the ten (§8.2): taking one, swinging it and what it breaks are seen by nobody. Only the
//    chain is heard (Rook, −8) and the glass missed (Tamsin, −8).
//  - A ride: whoever stands in the car as it sets off rides it, a cut to black and the place below (or above), with the
//    shaft's scene over the eight seconds. Its end puts the car where the ride took it.
//  - A spawn trip goes down by itself and comes up with its cargo: Tove on day 2, the stores on a wreck day, an unnamed
//    character on a morning one took a slot, and anyone restored. Left at the bottom, the car comes back after 60 s.
//  - Rescue: a Husk following you that comes to the car at the top is taken down, and comes up as their old self (a
//    night rescue); Husks that followed you into the car below come up with you (a day rescue).

/** The axe in its chopping block, a step east of the woodpile's front (§8.2). */
const WOODPILE = BASE_PROPS.find((p) => p.id === 'woodpile')!;
export const AXE_SPOT: Readonly<Pt> = Object.freeze({ x: WOODPILE.x + 2.2, z: WOODPILE.z });
/** The fire case on the cookhouse's front wall, to the right of its door (§8.3: "Break glass in case of fire"). */
const COOKHOUSE = BASE_PROPS.find((p) => p.id === 'cookhouse')!;
export const CASE_SPOT: Readonly<Pt> = Object.freeze({ x: COOKHOUSE.x + 3.5, z: COOKHOUSE.z - COOKHOUSE.d / 2 - 0.2 });
/** Reaches: the block and the case, a tree's trunk past its radius, the car's button. */
const REACH = 1.6;
const TREE_REACH = 1.8;
/** NPC_05 (Bram's Husk) reaches for his axe from this near (§8.2). */
const BRAM_HUSK = 4;
const WOOD_REACH = 4;
const PRIORITY = 2;

const NONE: readonly never[] = Object.freeze([]);

const use = (id: LiftPromptId, kind: StoryUse['use'], at: Pt, reach: number): StoryUse => ({
  use: kind, x: at.x, z: at.z, reach, priority: PRIORITY, prompt: LIFT_UI[id].prompt, verb: LIFT_UI[id].verb,
});
const within = (p: Pt, u: StoryUse): boolean => Math.hypot(p.x - u.x, p.z - u.z) <= u.reach;

/** The next tree an axe fells (people/duties FELL_ORDER), or null when none is left. */
function nextTree(felled: number): { x: number; z: number; r: number } | null {
  const i = FELL_ORDER[felled];
  return i === undefined ? null : TREES[i];
}

export function liftBeat(run: LiftRun): Beat {
  /** The time at the last step: the trips are those whose time the clock passed since. */
  let last: TimePoint | null = null;
  /** The night NPC_05 last reached for the axe (once a night). */
  let woodNight = -1;

  /** Whether the player stands in the car at the top: only through an open door (chained, the car is a closed box). */
  const inside = (c: StoryCtx): boolean => inCarTop(c.player.x, c.player.z) && doorOpen(c.story.lift, c.dev, c.tp);

  function usesAbove(c: StoryCtx): StoryUse[] {
    const lift = c.story.lift, axe = heldAxe(lift), out: StoryUse[] = [];
    if (!lift.axes.includes('bram')) out.push(use('axe', 'axeTake', AXE_SPOT, REACH));
    const whole = glassWhole(lift, c.dev, c.tp);
    if (whole && axe !== null) out.push(use('glass', 'glassBreak', CASE_SPOT, REACH));
    if (!whole && !lift.axes.includes('cass')) out.push(use('fireaxe', 'fireAxeTake', CASE_SPOT, REACH));
    const m = run.motion;
    if (m.at === 'top' && lift.chain !== 'none' && !doorOpen(lift, c.dev, c.tp)) {
      const u = use('chain', 'chainCut', CHAIN_AT, LIFT.chainReach);
      if (run.strikes > 0) u.prompt = `${u.prompt} (${run.strikes}/${LIFT.strikes})`;
      out.push(u);
    }
    if (m.at === 'top' && inside(c)) out.push(use('down', 'liftDown', LIFT_SPOT, LIFT.buttonReach));
    const tree = axe === null ? null : nextTree(c.people.felled);
    if (tree) out.push(use('fell', 'treeFell', tree, tree.r + TREE_REACH));
    return out;
  }

  function usesBelow(c: StoryCtx): StoryUse[] {
    return run.motion.at === 'bottom' && inCarBottom(c.player.x, c.player.z, BOTTOM) ? [use('up', 'liftUp', BOTTOM, LIFT.buttonReach)] : [];
  }

  function uses(c: StoryCtx): readonly StoryUse[] {
    if (c.talking !== null || c.player.hidden || run.riding !== null) return NONE;
    return isBelow(c.player.x, c.player.z) ? usesBelow(c) : usesAbove(c);
  }

  /** The car sets off with you in it: the cut, the place at the other end, and the shaft's scene over the way. */
  function ride(way: 'down' | 'up', out: StoryCue[]): void {
    run.riding = way;
    out.push(
      { kind: 'cut', atOnce: true },
      { kind: 'place', spot: way === 'down' ? { ...BOTTOM, yaw: 0 } : { ...LIFT_OUT } },
      { kind: 'scene', id: way === 'down' ? 'liftDown' : 'liftUp' },
    );
  }

  /** Someone restored (§7.5, §8.6, P17): the flag that stops their Husk, the roster (a slot, or the wait), and the log. */
  function restore(c: StoryCtx, owner: HuskOwner, out: StoryCue[]): void {
    if (hasFlag(c.people, rescuedFlag(owner))) return;
    setFlag(c.people, rescuedFlag(owner), c.tp.day);
    if (owner === 'you') {
      out.push({ kind: 'log', log: 'rescue', subject: owner, place: 'roster' }); // Remy has no place in the cast: restored as a flag
      return;
    }
    const r = rosterOf(c.people);
    const full = !onRoster(r, owner) && !r.reserves.includes(owner) && freeSlot(r) < 0;
    out.push({ kind: 'arrive', id: owner }, { kind: 'log', log: 'rescue', subject: owner, place: full ? 'reserve' : 'roster' });
  }

  /** The car arrived: at the top, what it brought (a restored person; the rest is the trip's look); the followers with you. */
  function arrived(c: StoryCtx, a: Arrival, out: StoryCue[]): void {
    if (!a || a.at !== 'top') return;
    if (a.cargo?.kind === 'restored') restore(c, a.cargo.owner, out);
    if (run.riding === 'up' || followersRode) {
      for (const o of run.followers) restore(c, o, out);
      run.followers = [];
      run.trail.clear();
      followersRode = false;
    }
  }
  /** The followers below were in the car as it set off up without your ride's scene (it is ended already). */
  let followersRode = false;

  /** The car on a step: its motion, and a ride for whoever stands in it as it sets off. */
  function move(c: StoryCtx, was: LiftAt, out: StoryCue[]): void {
    const m = run.motion;
    const a = stepMotion(m, c.dt, isBelow(c.player.x, c.player.z));
    arrived(c, a, out);
    if (run.riding !== null) return;
    if (was === 'top' && m.at === 'down' && inside(c)) ride('down', out);
    else if (was === 'bottom' && m.at === 'up' && inCarBottom(c.player.x, c.player.z, BOTTOM)) {
      followersRode = run.followers.length > 0;
      ride('up', out);
    }
  }

  /** The ride's scene ended: the car is where the ride took it. */
  function rideDone(c: StoryCtx, id: string, out: StoryCue[]): void {
    const m = run.motion, way = run.riding;
    if ((id !== 'liftDown' || way !== 'down') && (id !== 'liftUp' || way !== 'up')) return;
    if (way === 'down' && (m.at === 'down' || m.at === 'top')) {
      m.at = 'bottom';
      m.t = 0;
    } else if (way === 'up' && m.at !== 'top') {
      const cargo = m.cargo;
      m.at = 'top';
      m.t = 0;
      m.cargo = null;
      arrived(c, { at: 'top', cargo }, out);
      run.riding = null;
      return;
    }
    if (way === 'up') arrived(c, { at: 'top', cargo: null }, out);
    run.riding = null;
  }

  /** A strike at the chain with the axe held: five cut it (§8.2). The first: Rook −8 and his line. */
  function strikeChain(c: StoryCtx, out: StoryCue[]): void {
    const lift = c.story.lift, axe = heldAxe(lift);
    if (axe === null) {
      out.push({ kind: 'toast', text: LIFT_TOAST.chained });
      return;
    }
    out.push({ kind: 'sound', id: 'chains', at: CHAIN_AT });
    if (!axeCuts(axe, lift.chain)) {
      out.push({ kind: 'toast', text: LIFT_TOAST.thick });
      return;
    }
    run.strikes++;
    if (run.strikes < LIFT.strikes) return;
    run.strikes = 0;
    if (lift.chain === 'thin') {
      lift.chain = 'none';
      out.push({ kind: 'log', log: 'chain1' });
      if (isAlive(c.people, 'rook')) {
        applyTrust(c.people, 'rook', 'smash', c.tp.day);
        out.push({ kind: 'say', who: 'rook', text: S9['rook.chain'] });
      }
    } else {
      lift.chain = 'none';
      lift.thickCut = true;
      out.push({ kind: 'log', log: 'chain2' });
    }
  }

  function act(c: StoryCtx, kind: StoryUse['use'], out: StoryCue[]): void {
    const lift = c.story.lift, m = run.motion;
    switch (kind) {
      case 'axeTake':
        if (lift.axes.includes('bram')) return;
        lift.axes.push('bram');
        out.push({ kind: 'log', log: 'axe', subject: 'bram' }, { kind: 'learn', source: 'bram.axe' });
        return;
      case 'glassBreak':
        if (lift.glassBroken || heldAxe(lift) === null) return;
        lift.glassBroken = true;
        out.push({ kind: 'sound', id: 'slab', at: CASE_SPOT }, { kind: 'log', log: 'glass' });
        if (isAlive(c.people, 'tamsin')) {
          applyTrust(c.people, 'tamsin', 'smash', c.tp.day);
          out.push({ kind: 'say', who: 'tamsin', text: S9['tamsin.glass'] });
        }
        return;
      case 'fireAxeTake':
        if (lift.axes.includes('cass')) return;
        lift.axes.push('cass');
        out.push({ kind: 'log', log: 'axe', subject: 'cass' });
        return;
      case 'chainCut':
        strikeChain(c, out);
        return;
      case 'liftDown':
      case 'liftUp':
        if (!buttonHere(c.dev, c.tp)) {
          out.push({ kind: 'toast', text: LIFT_TOAST.nobutton });
          return;
        }
        if (!send(m, kind === 'liftDown' ? 'down' : 'up')) return;
        out.push({ kind: 'sound', id: 'cageLift' });
        if (kind === 'liftUp') followersRode = run.followers.length > 0;
        ride(kind === 'liftDown' ? 'down' : 'up', out);
        return;
      case 'treeFell': {
        if (nextTree(c.people.felled) === null) return;
        c.people.felled++;
        c.people.stores.logs = Math.min(MAX_STORE, c.people.stores.logs + LOGS_A_TREE);
        out.push({ kind: 'sound', id: 'timber' }, { kind: 'toast', text: LIFT_TOAST.logs });
        return;
      }
      default:
        return;
    }
  }

  /** A Husk following you (§8.6) at the car's rim at the top: the lift takes it down, and brings its person up. */
  function takeFollowers(c: StoryCtx, out: StoryCue[]): void {
    if (run.motion.at !== 'top' || !doorOpen(c.story.lift, c.dev, c.tp)) return; // in only by an open door
    for (const h of c.husks) {
      if (h.mode !== 'called' || Math.hypot(h.x - LIFT_SPOT.x, h.z - LIFT_SPOT.z) > LIFT.huskIn) continue;
      const owner = ownerOf(h.id, c.story.husks.extra);
      if (owner === null) continue;
      out.push({ kind: 'removeHusk', id: h.id });
      spawn(run.motion, { kind: 'restored', owner });
    }
  }

  /** NPC_05 reaches for Bram's axe in your hand (§8.2): "Wood…", once a night. */
  function bramReaches(c: StoryCtx, out: StoryCue[]): void {
    if (heldAxe(c.story.lift) !== 'bram' || woodNight === c.tp.day) return;
    const h = c.husks.find((v) => v.id === BRAM_HUSK && v.mode !== 'called');
    if (!h || Math.hypot(h.x - c.player.x, h.z - c.player.z) > WOOD_REACH) return;
    woodNight = c.tp.day;
    out.push({ kind: 'say', who: null, text: S9['bram.wood'] });
  }

  function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    for (const i of inputs) if (i.kind === 'sceneDone') rideDone(c, i.id, out);
    const was = run.motion.at;
    const toveDue = onRoster(rosterOf(c.people), 'tove') && !hasFlag(c.people, 'came.tove');
    if (last) for (const cargo of tripsDue(last, c.tp, rosterOf(c.people), toveDue)) spawn(run.motion, cargo);
    last = { ...c.tp };
    move(c, was, out);
    if (run.riding === null) {
      const here = uses(c);
      for (const i of inputs) {
        if (i.kind !== 'use') continue;
        const u = here.find((x) => x.use === i.use);
        if (u && within(c.player, u)) act(c, i.use, out);
      }
    }
    takeFollowers(c, out);
    bramReaches(c, out);
  }

  /** The axe held, on the HUD's items line (S18 hud.axe). */
  function hud(c: StoryCtx): Partial<StoryHud> {
    const axe = heldAxe(c.story.lift);
    return axe === null ? {} : { items: HUD_AXE[axe] };
  }

  /** The axe in its block, the fire case, and the chain on the door (above ground only). */
  function props(c: StoryCtx): readonly PropView[] {
    if (isBelow(c.player.x, c.player.z)) return NONE;
    const lift = c.story.lift, out: PropView[] = [];
    if (!lift.axes.includes('bram')) out.push({ id: 'axe', state: 'block', x: AXE_SPOT.x, z: AXE_SPOT.z, yaw: 0 });
    const glass = glassWhole(lift, c.dev, c.tp) ? 'whole' : 'broken', axe = lift.axes.includes('cass') ? 'empty' : 'axe';
    out.push({ id: 'fireCase', state: `${glass}.${axe}`, x: CASE_SPOT.x, z: CASE_SPOT.z, yaw: Math.PI }); // on the cookhouse's north wall, facing out
    if (lift.chain !== 'none' && !doorOpen(lift, c.dev, c.tp)) out.push({ id: 'chain', state: lift.chain, x: CHAIN_AT.x, z: CHAIN_AT.z, yaw: 0 });
    return out;
  }

  return { id: 'lift', step, uses, hud, props };
}
