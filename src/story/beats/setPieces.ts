import { DIRS, canPass, edgeCells, cellCenter, edgeCenter, neighbor, worldToCell } from '../../core/grid';
import type { Beat, PropView, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import type { DevSave } from '../devlog';
import { NOTHING_HEARD } from '../heard';
import { humanityOf } from '../humanity';
import { pieceDay, pieceLine, type PieceId } from '../pieceIds';
import { BUTTON_PRESSES } from '../patches';
import { SECRET } from '../survey';
import { PROMPT_ORDER, S20_NOTES, S20_SCREEN, S20_UI, type PromptStepId } from '../script/s20';
import { pieceFixed, pieceOpen, piecePads, pieceSites, type PieceSite } from '../setPieces';
import { propYawFromScene } from '../scene';
import { ON_WALL, ROOM } from './climb';
import type { Pad } from '../tops';

// The maze's set pieces in a run (S20; design docs/superpowers/specs/2026-12-05-maze-set-pieces-design.md): six places
// where the dev predicts, prompts and patches the bot. Each runs once a day from day 2, the button from day 1 (story/setPieces pieceOpen): its
// first line on the way in (the piece's own, or `again` on a later day this pass, or `lastTime` in a later pass, or its
// `fixed` line once the build has patched it), then its act, logged as `setpiece` for P22–P26. The only live wall edit
// is the Two Doors' seal of the doorway it opened, kept on the shared PieceRun until the day ends; the Desk sends you
// back down with the `oob` cue. Nothing is said, and nothing moves on, with a Husk near. `run.active` names the piece
// in play, so the live narrator holds its reactions (game/liveNarrator).

/** What the beat shares with the run: the piece in play, and its live wall edits (worldSystem merges them). */
export interface PieceRun {
  active: PieceId | null;
  open: number[];
  closed: number[];
  laps: number;
  presses: number;
  prompt: PromptStepId | null;
}
export const newPieceRun = (): PieceRun => ({ active: null, open: [], closed: [], laps: 0, presses: 0, prompt: null });

/** Metres from a piece that start it, and that end one in play. */
export const APPROACH = 8;
const LEAVE = 12;
/** Seconds after the right door before the dev seals it. */
export const SEAL_AFTER = 3;
/** A Husk this near (m) holds every piece. */
const HUSK_NEAR = 10;
/** How near (m) the button is pressed, and the card calls it `here`. */
export const BUTTON_REACH = 1.5;
const THANKS_R = 4, THANKS_AFTER = 20;
const PAD_REACH = 2.5, PAD_LEVEL = 0.15;
/** A pad's Use outranks the wall top's own (Sit, Stand, Climb down: the climb's ON_WALL), at your feet as theirs are. */
const PAD_USE_PRIORITY = ON_WALL.priority + 1;
/** Seconds from the desk's line to the trip back down. */
const OOB_AFTER = 6; // the storybook "back you go" is two pages: the black comes after it, not over it
const MARK_R = 0.6, MARK_START = 5, NORTH_TOL = 0.35, STILL_FOR = 10, STILL_MOVE = 0.2, SPEAK_FOR = 6, NUDGE_AFTER = 30, OBEY_LEAVE = 8;

const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
/**
 * Whether a piece at (x, z) is in plain sight of the player's cell: the same cell, or straight down open cells to it. The
 * dev says nothing about, and holds nothing back for, a piece on the far side of a wall.
 */
function inSight(c: StoryCtx, x: number, z: number): boolean {
  const from = c.player.cell, to = worldToCell(x, z);
  if (from < 0 || to < 0) return false;
  if (from === to) return true;
  for (const d of DIRS) {
    for (let cell = from; cell >= 0 && canPass(c.walls, cell, d);) {
      cell = neighbor(cell, d);
      if (cell === to) return true;
      const p = cell >= 0 ? cellCenter(cell) : null;
      if (!p || dist(p.x, p.z, c.player.x, c.player.z) > LEAVE) break;
    }
  }
  return false;
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Whether a step from `from` to `to` went through `edge`. */
const through = (edge: number, from: number, to: number): boolean => {
  const [a, b] = edgeCells(edge);
  return (from === a && to === b) || (from === b && to === a);
};

/**
 * What a piece's `lastTime` lines say was done in an earlier pass (S20: "You took the right door last time", "You
 * pressed it … A lot", "Three times"): the acts logged then, so the dev never remembers what did not happen. The Prompt
 * Mark's ("Some of them") needs only that its prompts were heard.
 */
const LAST_ACT: Readonly<Record<PieceId, { place: string; n: number } | null>> = {
  doors: { place: 'right', n: 1 }, button: { place: 'press', n: 3 }, corridor: { place: 'lap3', n: 1 },
  floatWall: { place: 'landed', n: 1 }, desk: { place: 'landed', n: 1 }, promptMark: null,
};

/** Lines of `id` said this pass on an earlier day; and whether a `lastTime` line is true (an earlier pass's act, none said this pass). */
function history(dev: Pick<DevSave, 'log' | 'pass'>, id: PieceId, today: number): { before: boolean; lastPass: boolean } {
  const head = `piece.${id}.`, act = LAST_ACT[id], acts = new Map<number, number>();
  let before = false, heard = false, thisPass = false;
  for (const e of dev.log) {
    if (e.p > dev.pass) continue;
    if (act && e.p < dev.pass && e.kind === 'setpiece' && e.subject === id && e.place === act.place) acts.set(e.p, (acts.get(e.p) ?? 0) + 1);
    if (e.kind !== 'said' || !e.subject?.startsWith(head)) continue;
    if (e.p === dev.pass) {
      thisPass = true;
      if (e.day < today) before = true;
    } else heard = true;
  }
  const done = act === null ? heard : [...acts.values()].some((n) => n >= act.n);
  return { before, lastPass: done && !thisPass };
}

interface Day {
  started: Set<PieceId>;
  done: Set<PieceId>;
  sealAt: number;
  oobAt: number;
  nearFor: number;
  thanked: boolean;
  returningButton: boolean;
  /** The button was in plain sight on this visit (inSight): from then on the piece is in play until the player is LEAVE away. */
  buttonSeen: boolean;
  corridor: { far: boolean; laps: number };
  prompt: { i: number; at: number; nudged: boolean; obeyed: number; anchor: { x: number; z: number; since: number } };
}
const newDay = (): Day => ({
  started: new Set(), done: new Set(), sealAt: -1, oobAt: -1, nearFor: 0, thanked: false, returningButton: false, buttonSeen: false, corridor: { far: false, laps: 0 },
  prompt: { i: -1, at: 0, nudged: false, obeyed: 0, anchor: { x: 0, z: 0, since: 0 } },
});

export function setPiecesBeat(run: PieceRun): Beat {
  let day = -1, now = 0, prevCell = -1, d = newDay();

  /** The piece's place, or undefined in a maze with no room for it: then it does nothing. */
  const site = (c: StoryCtx, id: PieceId): PieceSite | undefined => pieceSites(c.world).find((s) => s.id === id);
  const padOf = (c: StoryCtx, id: PieceId): Pad | null => (c.dev ? piecePads(c.world, c.dev).find((p) => p.id === `piece.${id}`) ?? null : null);
  const onPad = (c: StoryCtx, p: Pad | null): boolean => {
    const up = c.story.climb.up;
    return p !== null && up != null && Math.abs(up.y - p.y) < PAD_LEVEL && dist(c.player.x, c.player.z, p.x, p.z) <= p.half + 0.5;
  };
  const fixed = (c: StoryCtx, id: PieceId): boolean => c.dev !== undefined && pieceFixed(c.dev, id);
  const isOpen = (c: StoryCtx, id: PieceId): boolean => c.dev !== undefined && pieceOpen(id, c.tp, c.dev, c.story.climbKept);
  const passage = (s: PieceSite | undefined): void => {
    if (s?.passage !== undefined && !run.open.includes(s.passage)) run.open.push(s.passage);
  };

  const reveal = (out: StoryCue[], id: PieceId): void => {
    out.push({ kind: 'toast', text: SECRET[id] });
  };

  /** Says the first of `slots` with a line not heard in this game; nothing when they were all heard. */
  function say(c: StoryCtx, out: StoryCue[], id: PieceId, ...slots: string[]): void {
    if (!c.dev) return;
    for (const slot of slots) {
      const l = pieceLine(c.heard ?? NOTHING_HEARD, c.seed, humanityOf(c.dev).stage, id, slot);
      if (l === null) continue;
      out.push({ kind: 'say', who: 'dev', id: l.id, text: l.text, fills: l.fills });
      return;
    }
  }
  const log = (out: StoryCue[], id: PieceId, place: string): void => void out.push({ kind: 'log', log: 'setpiece', subject: id, place });
  /** The first line of `id` today: fixed, again, last time, or `first`. */
  function open(c: StoryCtx, out: StoryCue[], id: PieceId, first: string): void {
    d.started.add(id);
    const h = c.dev ? history(c.dev, id, c.tp.day) : { before: false, lastPass: false };
    if (id === 'button') d.returningButton = h.before || h.lastPass;
    if (h.before) say(c, out, id, 'again');
    else if (h.lastPass) say(c, out, id, 'lastTime');
    else say(c, out, id, first, 'again'); // heard, with no log of it: a Reinstall forgot the log, not the player
  }

  function doors(c: StoryCtx, out: StoryCue[]): void {
    const s = site(c, 'doors'), cell = c.player.cell;
    if (!s) return;
    if (d.sealAt >= 0 && now >= d.sealAt) {
      d.sealAt = -1;
      if (!run.closed.includes(s.edges[1]!)) run.closed.push(s.edges[1]!);
      say(c, out, 'doors', 'seal');
    }
    if (d.done.has('doors')) return;
    if (!d.started.has('doors')) {
      if (dist(c.player.x, c.player.z, s.x, s.z) > APPROACH) return;
      if (fixed(c, 'doors')) {
        d.started.add('doors');
        d.done.add('doors');
        say(c, out, 'doors', 'fixed');
        return;
      }
      open(c, out, 'doors', 'predict');
    }
    if (dist(c.player.x, c.player.z, s.x, s.z) > LEAVE) {
      d.done.add('doors'); // walked on without choosing: today's doors are over
      return;
    }
    run.active = 'doors';
    // Through a doorway: from one of its cells to the other, this step.
    const k = s.edges.findIndex((e) => through(e, prevCell, cell));
    if (k < 0) return;
    const side = k === 0 ? 'left' : 'right';
    d.done.add('doors');
    log(out, 'doors', side);
    say(c, out, 'doors', side);
    if (side === 'right') {
      d.sealAt = now + SEAL_AFTER;
      reveal(out, 'doors');
    }
  }

  function button(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    const s = site(c, 'button');
    if (!s) return;
    const r = dist(c.player.x, c.player.z, s.x, s.z), gone = fixed(c, 'button');
    // In through the hole, hoping for whoever knocked back: there is only the dev's comment (story/mazeNotes behindNote).
    // Not over the top of it while it is shut.
    if (s.passage !== undefined && run.open.includes(s.passage) && prevCell === s.cell && through(s.passage, prevCell, c.player.cell)) say(c, out, 'button', 'through');
    if (r > LEAVE) d.buttonSeen = false;
    else if (r <= APPROACH) d.buttonSeen ||= inSight(c, s.x, s.z);
    if (r <= APPROACH && d.buttonSeen) {
      run.active = 'button';
      if (!d.started.has('button')) {
        if (gone) d.started.add('button');
        else open(c, out, 'button', 'near');
      }
    }
    if (inputs.some((i) => i.kind === 'use' && i.use === 'pieceButton')) {
      if (gone) {
        out.push({ kind: 'toast', text: S20_NOTES.removedBot });
        if (!d.done.has('button')) say(c, out, 'button', 'removed');
        d.done.add('button');
      } else {
        const n = pressesToday(c) + 1;
        run.presses = n;
        if (n >= BUTTON_PRESSES) passage(s);
        if (n === BUTTON_PRESSES) reveal(out, 'button');
        log(out, 'button', 'press');
        if (n <= 5) say(c, out, 'button', n === 1 && d.returningButton ? 'pressAgain' : `press${n}`);
      }
    }
    if (!gone && !d.thanked && pressesToday(c) === 0 && r <= THANKS_R) {
      d.nearFor += c.dt;
      if (d.nearFor >= THANKS_AFTER) {
        d.thanked = true;
        say(c, out, 'button', 'thanks');
      }
    } else d.nearFor = 0;
  }
  const pressesToday = (c: StoryCtx): number =>
    c.dev ? c.dev.log.filter((e) => e.kind === 'setpiece' && e.subject === 'button' && e.place === 'press' && e.p === c.dev!.pass && e.day === c.tp.day).length : 0;

  function corridor(c: StoryCtx, out: StoryCue[]): void {
    const s = site(c, 'corridor'), ring = s?.ring ?? [];
    if (d.done.has('corridor') || ring.length === 0) return;
    const i = ring.indexOf(c.player.cell);
    if (!d.started.has('corridor')) {
      if (i < 0) return;
      if (fixed(c, 'corridor')) {
        d.started.add('corridor');
        d.done.add('corridor');
        say(c, out, 'corridor', 'fixed');
        return;
      }
      open(c, out, 'corridor', 'enter');
      d.corridor = { far: false, laps: 0 };
    }
    if (i < 0) {
      const near = ring.some((cell) => {
        const p = cellCenter(cell);
        return dist(c.player.x, c.player.z, p.x, p.z) <= 6;
      });
      if (!near) {
        d.done.add('corridor');
        say(c, out, 'corridor', 'leave');
      }
      return;
    }
    run.active = 'corridor';
    const half = Math.floor(ring.length / 2), off = Math.min(i, ring.length - i);
    if (off >= half) d.corridor.far = true;
    if (i === 0 && d.corridor.far) {
      d.corridor.far = false;
      d.corridor.laps++;
      run.laps = d.corridor.laps;
      say(c, out, 'corridor', `lap${d.corridor.laps}`);
      if (d.corridor.laps >= 3) {
        d.done.add('corridor');
        log(out, 'corridor', 'lap3');
        reveal(out, 'corridor');
      }
    }
  }

  function floatWall(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    const p = padOf(c, 'floatWall');
    if (p === null) {
      // Fixed: nothing in the sky, which the dev says once a day to anyone looking up from under it.
      const s = site(c, 'floatWall');
      if (!d.started.has('floatWall') && fixed(c, 'floatWall') && s?.pad && dist(c.player.x, c.player.z, s.pad.x, s.pad.z) <= APPROACH && !c.story.climb.up) {
        d.started.add('floatWall');
        say(c, out, 'floatWall', 'fixed');
      }
      return;
    }
    if (!onPad(c, p)) return;
    run.active = 'floatWall';
    if (!d.started.has('floatWall')) {
      open(c, out, 'floatWall', 'landed');
      log(out, 'floatWall', 'landed');
      passage(site(c, 'floatWall'));
      reveal(out, 'floatWall');
    }
    if (inputs.some((i) => i.kind === 'use' && i.use === 'pieceNote')) {
      out.push({ kind: 'toast', text: S20_NOTES.todoArt });
      say(c, out, 'floatWall', 'note');
    }
  }

  function desk(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    if (d.oobAt >= 0 && now >= d.oobAt) {
      d.oobAt = -1;
      out.push({ kind: 'oob' }, { kind: 'place', spot: { ...ROOM }, level: true }); // back to your room, as a fall off the tops is
      return;
    }
    const p = padOf(c, 'desk');
    if (!onPad(c, p)) return;
    run.active = 'desk';
    const moved = fixed(c, 'desk');
    if (!d.started.has('desk')) {
      if (moved) {
        d.started.add('desk');
        say(c, out, 'desk', 'fixed');
      } else {
        open(c, out, 'desk', 'landed');
        log(out, 'desk', 'landed');
      }
    }
    if (!moved && !d.done.has('desk') && inputs.some((i) => i.kind === 'use' && i.use === 'pieceDesk')) {
      d.done.add('desk');
      log(out, 'desk', 'desk');
      reveal(out, 'desk');
      say(c, out, 'desk', 'use');
      d.oobAt = now + OOB_AFTER;
    }
  }

  function promptMark(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
    if (d.done.has('promptMark')) return;
    const s = site(c, 'promptMark'), q = d.prompt;
    if (!s) return;
    const r = dist(c.player.x, c.player.z, s.x, s.z);
    const ask = (i: number): void => {
      q.i = i;
      q.at = now;
      q.nudged = false;
      q.anchor = { x: c.player.x, z: c.player.z, since: now };
      const step = PROMPT_ORDER[i]!;
      run.prompt = step;
      out.push({ kind: 'toast', text: S20_SCREEN[step] });
      say(c, out, 'promptMark', step);
    };
    if (!d.started.has('promptMark')) {
      if (r > MARK_START) return;
      d.started.add('promptMark');
      const h = c.dev ? history(c.dev, 'promptMark', c.tp.day) : { before: false, lastPass: false };
      if (h.before || h.lastPass) say(c, out, 'promptMark', h.before ? 'again' : 'lastTime');
      ask(0);
      return;
    }
    run.active = 'promptMark';
    const step: PromptStepId = PROMPT_ORDER[q.i]!;
    if (step !== 'leave' && r > LEAVE) {
      d.done.add('promptMark');
      run.prompt = null;
      say(c, out, 'promptMark', 'abandoned');
      return;
    }
    if (dist(c.player.x, c.player.z, q.anchor.x, q.anchor.z) > STILL_MOVE) q.anchor = { x: c.player.x, z: c.player.z, since: now };
    if (step === 'still' && inputs.some((i) => i.kind === 'jump')) {
      d.done.add('promptMark');
      run.prompt = null;
      out.push({ kind: 'log', log: 'setpiece', subject: 'defy', place: 'promptMark' });
      say(c, out, 'promptMark', 'defy');
      reveal(out, 'promptMark');
      return;
    }
    const obeyed =
      step === 'mark' ? r <= MARK_R
        : step === 'north' ? Math.abs(wrap(c.player.yaw)) <= NORTH_TOL
          : step === 'jump' ? inputs.some((i) => i.kind === 'jump')
            : step === 'still' ? now - q.anchor.since >= STILL_FOR && now - q.at >= STILL_FOR
              : step === 'leave' ? r >= OBEY_LEAVE
                : false;
    if (step === 'speak' && now - q.at >= SPEAK_FOR) {
      const hello = c.dev?.log.some((e) => e.p === c.dev!.pass && e.kind === 'said' && e.subject?.startsWith('piece.button.press5.'));
      say(c, out, 'promptMark', hello ? 'heard' : 'noMic');
      ask(q.i + 1);
      return;
    }
    if (obeyed) {
      q.obeyed++;
      if (step === 'leave') {
        d.done.add('promptMark');
        run.prompt = null;
        log(out, 'promptMark', 'obeyed');
        say(c, out, 'promptMark', q.obeyed >= PROMPT_ORDER.length - 1 ? 'perfect' : 'good');
        return;
      }
      say(c, out, 'promptMark', 'good');
      ask(q.i + 1);
      return;
    }
    if (!q.nudged && now - q.at >= NUDGE_AFTER) {
      q.nudged = true;
      say(c, out, 'promptMark', 'nudge');
    }
  }

  return {
    id: 'setPieces',
    uses(c): readonly StoryUse[] {
      const out: StoryUse[] = [];
      if (!isOpen(c, 'button')) return out; // the first out: the others are open only when it is
      const b = site(c, 'button');
      if (b && dist(c.player.x, c.player.z, b.x, b.z) <= BUTTON_REACH) {
        const [prompt, verb] = fixed(c, 'button') ? [S20_UI.readVerb, S20_UI.read] : [S20_UI.pressVerb, S20_UI.press]; // once taken out, only its note is left
        out.push({ use: 'pieceButton', x: b.x, z: b.z, reach: BUTTON_REACH, priority: 0, prompt, verb });
      }
      const w = padOf(c, 'floatWall');
      const feet = { x: c.player.x, z: c.player.z, reach: PAD_REACH, priority: PAD_USE_PRIORITY };
      if (w && onPad(c, w)) out.push({ use: 'pieceNote', ...feet, prompt: S20_UI.readVerb, verb: S20_UI.read });
      const k = padOf(c, 'desk');
      if (k && onPad(c, k) && !fixed(c, 'desk') && !d.done.has('desk')) out.push({ use: 'pieceDesk', ...feet, prompt: S20_UI.deskVerb, verb: S20_UI.desk });
      return out;
    },
    step(c, inputs, out) {
      now += c.dt;
      if (c.tp.day !== day) {
        day = c.tp.day;
        d = newDay();
        Object.assign(run, newPieceRun());
      }
      run.active = null;
      const cell = c.player.cell;
      const clear = !c.husks.some((h) => dist(h.x, h.z, c.player.x, c.player.z) <= HUSK_NEAR);
      if (clear && isOpen(c, 'button')) button(c, inputs, out);
      if (clear && isOpen(c, 'doors')) {
        doors(c, out);
        corridor(c, out);
        floatWall(c, inputs, out);
        desk(c, inputs, out);
        promptMark(c, inputs, out);
      }
      prevCell = cell;
    },
    props(c): readonly PropView[] {
      const out: PropView[] = [];
      for (const s of pieceSites(c.world)) {
        if (c.tp.day < pieceDay(s.id)) continue;
        // Existing chalk X props. The button grows a row, the loop gains another mark on each lap.
        const mark = (x: number, z: number, n: number): void => {
          out.push({ id: 'mark', key: `survey.${s.id}.${n}`, state: '*', x, z, yaw: s.yaw });
        };
        if (s.id === 'button') for (let i = 0; i < Math.min(run.presses, 5); i++) {
          const along = (i - 2) * 0.6;
          mark(s.x + Math.sin(s.yaw) + along * Math.cos(s.yaw), s.z - Math.cos(s.yaw) + along * Math.sin(s.yaw), i);
        }
        if (s.ring && !fixed(c, 'corridor')) {
          for (let i = 0; i < s.ring.length; i++) {
            const at = cellCenter(s.ring[i]!);
            mark(at.x, at.z, i);
          }
          for (let i = 0; i < run.laps; i++) mark(s.x + (i - 1) * 0.8, s.z + 0.9, s.ring.length + i);
        }
        if (s.launch && !fixed(c, s.id)) {
          const floor = cellCenter(s.launch.cell);
          mark((s.launch.x + floor.x) / 2, (s.launch.z + floor.z) / 2, 0);
        }
        if (s.id === 'doors' && !fixed(c, 'doors')) {
          const right = edgeCenter(s.edges[1]!);
          mark(right.x - Math.sin(s.yaw), right.z + Math.cos(s.yaw), 0);
        }
        if (s.id === 'button') out.push({ id: 'button', state: fixed(c, 'button') ? 'removed' : 'whole', x: s.x, z: s.z, yaw: propYawFromScene(s.yaw) }); // its sign to the cell
        if (s.id === 'promptMark') {
          out.push({ id: 'mark', state: '*', x: s.x, z: s.z, yaw: s.yaw });
          out.push({ id: 'screen', state: '*', x: s.x - Math.sin(s.yaw) * 0.85, z: s.z + Math.cos(s.yaw) * 0.85, yaw: propYawFromScene(s.yaw) }); // on the wall behind the mark
        }
        const p = s.id === 'floatWall' || s.id === 'desk' ? padOf(c, s.id) : null;
        if (p && s.id === 'floatWall') out.push({ id: 'floatWall', state: '*', x: p.x, z: p.z, y: p.y, yaw: s.yaw });
        if (p && s.id === 'desk') out.push({ id: 'desk', state: fixed(c, 'desk') ? 'moved' : 'whole', x: p.x, z: p.z, y: p.y, yaw: s.yaw });
      }
      return out;
    },
  };
}
