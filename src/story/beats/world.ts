import { CONFIG } from '../../config';
import { SIDE_UNIT, cellCenter } from '../../core/grid';
import { upSpot } from '../burrow';
import { burntFlag } from '../../people/breakables';
import { hasFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import { NAME_REACH, learnedFlag, sourceOwner } from '../huskNames';
import { KEEPSAKE_PRIORITY } from '../memories';
import { RIGHT_ROOT, rootWalls } from '../rootWalls';
import { S18W } from '../script/s18w';
import { S9 } from '../script/s9';
import { crossed, isShortcut } from '../shortcuts';
import { isRingEdge } from '../setPieces';
import { faceAhead, zoneName, type Face } from '../tops';
import { MAX_DOORS, type WallId } from '../worldSave';
import { worldSpots, type WallNote } from '../worldSpots';
import { NIGHT_SIX, pickedChoice } from '../nightSix';

/**
 * Walk out at the `// TODO` door, your name written: over the climb's Use on the same wall (beats/climb's 2, a white
 * model stretch in front of you), as night 7's own ways out are (game/lastNights, 4). At the keepsakes' 2 the nearer
 * climb won a step from the door, and Walk out showed only further back (beta stage 14).
 */
export const WRITE_OUT_PRIORITY = 4;
/**
 * The door tool on the outer wall: over the climb's Use (beats/climb's 2, offered at your own spot on any white-model
 * face, and the outer wall is white all along), so its ways out (the grey zone, White at the `// TODO` cell) are reached.
 * Inner walls keep 0: Kit's route and the climbs come first there (beta stage 14).
 */
export const DOOR_OUT_PRIORITY = 3;

// The world (beta stage 08, spec §3.2, §7.1, §10.2): what the player does to the maze and finds in it.
// - Shortcuts: each crossing of one (story/shortcuts) is logged `shortcut`, its zone the place; P3 seals one taken three
//   times in a day (game/worldSystem writes the seal at the build).
// - The wall notes: Juno's in vault 1 and Arlo's in the sealed zone, read with Look (`nameRead`): their words, and the
//   Husk's name learned.
// - The door tool: taken in vault 2; facing a wall with it, Cut a door makes a door that stands until the next build
//   (logged `door`: P8). On the `// TODO` cell with no name it opens onto White.
// - The sealed zone: walking into the right root wall (over the sealed door) for PUSH_SECONDS takes you through it
//   (the root wall with no collision); on day 7 the 21:00 build opens the door; with Write Yourself's flag (`written`,
//   lane 07) the `// TODO` cell has a door you walk out of.
// - The morning after Husks came through the base north wall (game/worldSystem marks it), Rook says so.

/** Seconds of walking into the right root wall that take you through it. */
export const PUSH_SECONDS = 3;
/** Within this of the root wall's face (the player's centre) counts as walking into it. */
const PUSH_NEAR = 0.95;
/** Facing within this of straight at it (cos 50°). */
const PUSH_COS = Math.cos((50 * Math.PI) / 180);
/** Seconds before the same shortcut crossed again counts again (a step back and forth on its line is one crossing). */
export const SHORTCUT_GAP = 5;
/** The door tool's use point stands this far into the corridor from the wall faced, answering within DOOR_REACH. */
const DOOR_OUT = 0.3, DOOR_REACH = 1.6;
/** The day the dev opens the sealed door at its first build (spec §3.2; TODO 7 asks you to walk in after it), in a beta run. */
export const OPEN_DAY = 7;

export interface WorldBeatOpts {
  /** Write Yourself's door flag (lane 07: `StorySave.lift.door`): the `// TODO` cell has a door for you. Never, by default. */
  written?: (c: StoryCtx) => boolean;
}

const near = (c: StoryCtx, p: { x: number; z: number }, reach: number): boolean => Math.hypot(c.player.x - p.x, c.player.z - p.z) <= reach;

/** The wall the door tool would cut now: a standing fixed wall, a seal, or the outer wall, faced; else null. */
export function doorFace(c: StoryCtx): Face | null {
  if (!c.story.world.tool) return null;
  const f = faceAhead(c.walls, c.player.x, c.player.z, c.player.yaw);
  if (!f) return null;
  if (f.edge >= 0 && c.world.fixed[f.edge] !== 1 && !c.story.world.sealed.includes(f.edge)) return null;
  return f;
}

/** A face's wall id (story/worldSave): `e<edge>`, or `b<cell><side>` for the outer wall. */
export const wallIdOf = (f: Pick<Face, 'edge' | 'cell' | 'side'>): WallId => (f.edge >= 0 ? `e${f.edge}` : `b${f.cell}${f.side}`);

export function worldBeat(opts: WorldBeatOpts = {}): Beat {
  const written = opts.written ?? (() => false);
  // Kept between frames, never saved: the cell last stepped, the clock the beat keeps, each shortcut's last crossing, and
  // how long the player has walked into the root wall.
  const memo = { cell: -1, clock: 0, crossedAt: new Map<number, number>(), push: 0, opened: false };

  const notes = (c: StoryCtx): WallNote[] => {
    const s = worldSpots(c.world);
    return [s.juno, s.arlo];
  };

  const unread = (c: StoryCtx, n: WallNote): boolean => !hasFlag(c.people, learnedFlag(sourceOwner(n.source)));

  const shortcuts = (c: StoryCtx, out: StoryCue[]): void => {
    const cell = c.player.cell, was = memo.cell;
    memo.cell = cell;
    if (was < 0 || cell < 0 || cell === was) return;
    const e = crossed(was, cell);
    if (e < 0 || !isShortcut(c.world, c.story.world.sealed, e) || isRingEdge(c.world, e)) return; // S20: the corridor's ring is P24's
    const last = memo.crossedAt.get(e);
    if (last !== undefined && memo.clock - last < SHORTCUT_GAP) return;
    memo.crossedAt.set(e, memo.clock);
    out.push({ kind: 'log', log: 'shortcut', subject: `e${e}`, place: zoneName(cell) });
  };

  const read = (c: StoryCtx, out: StoryCue[]): void => {
    const n = notes(c).find((k) => near(c, k.at, NAME_REACH));
    if (!n) return;
    out.push({ kind: 'toast', text: n.text });
    if (unread(c, n)) out.push({ kind: 'learn', source: n.source });
  };

  const cut = (c: StoryCtx, out: StoryCue[]): void => {
    const f = doorFace(c);
    if (!f) return;
    const w = c.story.world, id = wallIdOf(f), todo = worldSpots(c.world).todo;
    out.push({ kind: 'log', log: 'door', subject: id, place: zoneName(f.cell) });
    if (f.cell === todo.cell && f.side === todo.side && c.story.name === null) {
      out.push({ kind: 'ending', id: 'white' });
      return;
    }
    if (!w.doors.includes(id)) w.doors = [...w.doors, id].slice(-MAX_DOORS);
  };

  /** Face either side of the real roots for three seconds. The inside always offers a way back to the maze. */
  const rootPush = (c: StoryCtx, out: StoryCue[]): void => {
    const root = rootWalls(c.world)[0];
    const back = c.player.cell === c.world.base.sealed.inside;
    if (c.run.coreDoorOpen || hasFlag(c.people, burntFlag(RIGHT_ROOT)) || (!back && c.player.cell !== root.cell)) {
      memo.push = 0;
      return;
    }
    const [dx, dz] = SIDE_UNIT[root.side], ux = back ? -dx : dx, uz = back ? -dz : dz;
    const depth = (root.wall.x - c.player.x) * ux + (root.wall.z - c.player.z) * uz - (back ? CONFIG.WALL_T : 0);
    const facing = Math.sin(c.player.yaw) * ux - Math.cos(c.player.yaw) * uz;
    if (depth > PUSH_NEAR || facing < PUSH_COS) {
      memo.push = 0;
      return;
    }
    memo.push += c.dt;
    if (memo.push < PUSH_SECONDS) return;
    memo.push = 0;
    const dest = cellCenter(back ? root.cell : c.world.base.sealed.inside);
    out.push({ kind: 'place', spot: { ...dest, yaw: Math.atan2(ux, -uz) } });
  };

  // A ladder back into the east branch. Require both pages, so descending never masks their Take prompt.
  // At the last build the regular door opens and entering the tunnel could trigger Recycle Bin.
  const ladder = (c: StoryCtx): StoryUse | null => {
    if (!c.dev || c.player.cell !== c.world.base.sealed.inside || c.story.climb.up || !c.run.pages[4] || !c.run.pages[5]
        || (c.tp.day === OPEN_DAY && c.tp.phase === 'night')) return null;
    const root = rootWalls(c.world)[0], [ux, uz] = SIDE_UNIT[root.side], at = cellCenter(c.player.cell);
    return { use: 'goDown', x: at.x - ux * 1.5, z: at.z - uz * 1.5, priority: 4, reach: 1.9,
      prompt: 'Climb down to bed 08', verb: 'Climb' };
  };

  const beat: Beat = {
    id: 'world',

    step(c, inputs: readonly StoryInput[], out) {
      memo.clock += c.dt;
      shortcuts(c, out);
      const spots = worldSpots(c.world), w = c.story.world;
      for (const input of inputs) {
        if (input.kind !== 'use') continue;
        if (input.use === 'nameRead') read(c, out);
        else if (input.use === 'goDown') {
          const r = ladder(c);
          if (r && near(c, r, r.reach)) {
            memo.push = 0;
            out.push({ kind: 'place', spot: { ...upSpot(), yaw: -Math.PI / 2 }, level: true });
            return;
          }
        }
        else if (input.use === 'toolTake' && !w.tool && near(c, spots.tool, NAME_REACH)) {
          w.tool = true;
          out.push({ kind: 'toast', text: S18W['world.tool.taken'] });
        } else if (input.use === 'doorMake') cut(c, out);
        else if (input.use === 'writeOut' && written(c) && near(c, spots.todo.at, NAME_REACH)) out.push({ kind: 'ending', id: 'write' });
      }
      rootPush(c, out);
      // A beta run's (its dev memory there): an old rig's story opens the core door by its own fire (beats/roots). Day 7's
      // first build opens it; so does "Let me go." pinned on night 6 ("OK. I'll open the door.", S7.3; beta 15a), whose
      // walk out is at the `// TODO` cell inside.
      const letGo = c.tp.day === NIGHT_SIX && pickedChoice(c.people.story.flags) === 'white';
      if (c.dev && (c.tp.day >= OPEN_DAY || letGo) && c.tp.phase === 'night' && !c.run.coreDoorOpen && !memo.opened) {
        memo.opened = true;
        out.push({ kind: 'coreDoor' });
      }
      const raid = w.raid;
      if (raid && !raid.said && c.tp.day > raid.day && c.tp.phase === 'day') {
        raid.said = true;
        out.push({ kind: 'say', who: 'rook', text: S9['rook.gotin'] });
      }
    },

    uses(c): readonly StoryUse[] {
      const out: StoryUse[] = [];
      const r = ladder(c);
      if (r) out.push(r);
      const spots = worldSpots(c.world), w = c.story.world;
      for (const n of notes(c)) {
        if (near(c, n.at, NAME_REACH * 2)) {
          out.push({ use: 'nameRead', x: n.at.x, z: n.at.z, reach: NAME_REACH, priority: KEEPSAKE_PRIORITY, prompt: S18W['world.read'], verb: S18W['world.read.verb'] });
        }
      }
      if (!w.tool && near(c, spots.tool, NAME_REACH * 2)) {
        out.push({ use: 'toolTake', x: spots.tool.x, z: spots.tool.z, reach: NAME_REACH, priority: KEEPSAKE_PRIORITY, prompt: S18W['world.tool.take'], verb: S18W['world.tool.take.verb'] });
      }
      const f = doorFace(c);
      if (f) {
        const x = c.player.x - f.nx * (f.dist - DOOR_OUT), z = c.player.z - f.nz * (f.dist - DOOR_OUT);
        out.push({ use: 'doorMake', x, z, reach: DOOR_REACH, priority: f.edge < 0 ? DOOR_OUT_PRIORITY : 0, prompt: S18W['world.tool.use'], verb: S18W['world.tool.use.verb'] });
      }
      if (written(c) && near(c, spots.todo.at, NAME_REACH * 2)) {
        out.push({ use: 'writeOut', x: spots.todo.at.x, z: spots.todo.at.z, reach: NAME_REACH, priority: WRITE_OUT_PRIORITY, prompt: S18W['world.write.out'], verb: S18W['world.write.out.verb'] });
      }
      return out;
    },
  };
  return beat;
}
