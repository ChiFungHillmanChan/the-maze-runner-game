import { CONFIG } from '../../config';
import { DIRS, SIDE_UNIT, WALL_FACE, anchorOf, canPass, cellCenter } from '../../core/grid';
import { segmentClear } from '../../core/los';
import { coreDoorSide } from '../../core/sealed';
import { hasFlag, setFlag, type Stores } from '../../people/state';
import { completeMission, missionStatus } from '../missions';
import type { Spot } from '../../people/places';
import type { Beat, HuskView, PropView, StoryCtx, StoryCue, StoryTarget, StoryUse } from '../beat';
import { F, mission } from '../ids';
import { trapCellOk } from '../sites';
import { aim, personTarget, targetSlot } from '../targets';

// The fire beat (C19-C21): Ewan builds a trap and a firebrand; at night the trap, set in a dead end and lit, lures a Husk,
// which burns; its core is carried to the core door's socket, which opens the sealed zone. The firebrand drives Husks back.
// The beat reads the story's items and its trap and core, and speaks through uses, cues and props: the game acts on them.

const FIRE = CONFIG.FIRE;
/** The use priority of setting, lighting, taking and the socket; the swing's is above it (C21: one priority). */
const USE_PRIORITY = 2;
const SWING_PRIORITY = 3;
/**
 * How far off the look a Husk can be and still be driven back: a mirror of REPEL_HALF_ARC (60 degrees) in game/nightFlow,
 * which pure code cannot import. A swing is offered only for a Husk the game's repel will move.
 */
const REPEL_HALF_ARC = Math.PI / 3;
/** The mode of a Husk already driven back (core/husk's 'flee'): another swing at it is wasted. */
const FLEEING: string = 'flee';

/** Whether the stores hold what one build costs. */
export const canBuildTrap = (stores: Pick<Stores, 'resin' | 'logs'>): boolean => stores.resin >= FIRE.resin && stores.logs >= FIRE.logs;

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The socket's use point on the core door's outside cell (`at`, with `spot` facing the door: where its scene is filmed
 * from), and where the socket stands on the wall, facing out (`wall`).
 */
export function socketSite(world: StoryCtx['world']): { at: { x: number; z: number }; spot: Spot; wall: Spot } {
  const { sealed } = world.base;
  const side = coreDoorSide(sealed);
  const [ux, uz] = SIDE_UNIT[side];
  const mid = cellCenter(sealed.outside);
  const at = anchorOf(sealed.outside, side);
  return {
    at,
    spot: { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) },
    wall: { x: mid.x + ux * WALL_FACE, z: mid.z + uz * WALL_FACE, yaw: Math.atan2(-ux, -uz) },
  };
}

/**
 * The trap's centre, facing out of the dead end through its one open side (a scene filmed from there looks along the way out).
 * dev/shots places its burn's trap by it too (burnEnd), so the shots and the bench film the trap where the story stands it.
 */
export function trapSpot(walls: StoryCtx['walls'], cell: number): Spot {
  const at = cellCenter(cell);
  const open = DIRS.find((d) => canPass(walls, cell, d));
  const [ux, uz] = open ? SIDE_UNIT[open] : [0, -1];
  return { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) };
}

const trapCentre = (c: StoryCtx): { x: number; z: number } | null => (c.story.trap ? cellCenter(c.story.trap.cell) : null);

const canSet = (c: StoryCtx): boolean =>
  c.story.trap === null && c.story.items.traps > 0 && c.player.cell >= 0 && trapCellOk(c.world, c.walls, c.player.cell);

function canLight(c: StoryCtx): boolean {
  const at = trapCentre(c);
  return at !== null && !c.story.trap!.lit && c.tp.phase === 'night' && dist(c.player, at) <= FIRE.useReach;
}

function canTake(c: StoryCtx): boolean {
  const { core } = c.story;
  return core !== null && core !== 'carried' && dist(c.player, cellCenter(core.cell)) <= FIRE.useReach;
}

const canSocket = (c: StoryCtx): boolean =>
  c.story.core === 'carried' && !c.run.coreDoorOpen && dist(c.player, socketSite(c.world).at) <= FIRE.useReach;

/**
 * The nearest Husk within a swing's reach, inside the repel's 60 degree half arc of the player's look (or on top of the
 * player), not already fleeing, on a clear line; or null. The player's forward is (sin yaw, -cos yaw).
 */
function swingTarget(c: StoryCtx): HuskView | null {
  if (c.story.items.swings < 1) return null;
  const fx = Math.sin(c.player.yaw), fz = -Math.cos(c.player.yaw);
  let best: HuskView | null = null, bestD = Infinity;
  for (const h of c.husks) {
    const d = dist(c.player, h);
    if (d > FIRE.swingReach || d >= bestD) continue;
    if (h.mode === FLEEING) continue;
    if (d > 1e-6 && ((h.x - c.player.x) * fx + (h.z - c.player.z) * fz) / d < Math.cos(REPEL_HALF_ARC)) continue;
    if (!segmentClear(c.walls, c.player.x, c.player.z, h.x, h.z)) continue;
    best = h;
    bestD = d;
  }
  return best;
}

/** The nearest Husk within the burn radius of the trap, or null. */
function huskInTrap(c: StoryCtx, at: { x: number; z: number }): HuskView | null {
  let best: HuskView | null = null, bestD = Infinity;
  for (const h of c.husks) {
    const d = dist(h, at);
    if (d <= FIRE.burnRadius && d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/** What is in hand, as the HUD's items line: "Trap · Firebrand 6", with the core while it is carried. */
function itemsLine(c: StoryCtx): string | null {
  const { traps, swings } = c.story.items;
  const parts: string[] = [];
  if (c.story.core === 'carried') parts.push('Core');
  if (traps > 0) parts.push(traps > 1 ? `Trap ×${traps}` : 'Trap');
  if (swings > 0) parts.push(`Firebrand ${swings}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * The guide's places for the fire (story/targets), kept by the beat and written afresh in place: Ewan's, and the socket's,
 * worked out once a world (it never moves in a run).
 */
interface FireTargets {
  readonly ewan: StoryTarget;
  readonly socket: StoryTarget;
  socketOf: StoryCtx['world'] | null;
}

/**
 * For the guide: Ewan, to ask for the trap, while getting ready is open; then the core door's socket, once the
 * whisperers have told of it and until the door is open. Null otherwise.
 */
function fireTarget(c: StoryCtx, t: FireTargets): StoryTarget | null {
  const flags = c.people.story.flags, day = c.tp.day;
  if (missionStatus('ready', flags, day) === 'open') return personTarget(c, 'ewan', t.ewan);
  if (missionStatus('kill', flags, day) !== 'open' || c.run.coreDoorOpen || !hasFlag(c.people, mission('whisper'))) return null;
  if (t.socketOf !== c.world) {
    const at = socketSite(c.world).at;
    aim(t.socket, at.x, at.z, 'socket');
    t.socketOf = c.world;
  }
  return t.socket;
}

export function makeFireBeats(): Beat[] {
  const targets: FireTargets = { ewan: targetSlot('ready'), socket: targetSlot('kill'), socketOf: null };
  // What the beat waits on between frames: the scene it asked for, the seconds to the next lure and to the next swing.
  // None of it is kept in a save; a scene or a swing is over before a save is made.
  let scene: { id: 'huskBurns'; husk: number } | { id: 'coreDoor' } | null = null;
  let lureIn = 0;
  let swingIn = 0;
  // Whether the game has been told to keep Husks stepping round the trap (the `watch` cue), so it is cued on change only.
  let watching = false;

  const build = (c: StoryCtx, out: StoryCue[]): void => {
    if (!canBuildTrap(c.people.stores)) return;
    c.people.stores.resin -= FIRE.resin;
    c.people.stores.logs -= FIRE.logs;
    c.story.items.traps += 1;
    c.story.items.swings += FIRE.brandSwings;
    setFlag(c.people, F.built, c.tp.day);
    out.push({ kind: 'toast', text: `You have a trap and a firebrand with ${FIRE.brandSwings} swings.` });
  };

  const useSwing = (c: StoryCtx, out: StoryCue[]): void => {
    if (swingIn > 0 || swingTarget(c) === null) return;
    c.story.items.swings -= 1;
    swingIn = FIRE.swingCooldown;
    out.push({ kind: 'repel', x: c.player.x, z: c.player.z, yaw: c.player.yaw, reach: FIRE.repelReach, seconds: FIRE.repelSeconds });
    out.push({ kind: 'sound', id: 'swing', at: { x: c.player.x, z: c.player.z } });
  };

  const beat: Beat = {
    id: 'fire',

    step(c, inputs, out) {
      swingIn = Math.max(0, swingIn - c.dt);
      lureIn = Math.max(0, lureIn - c.dt);
      const day = c.tp.day;
      // A scene the story no longer stands in (a reload or Continue: the queue is gone, the beat is not) never ends.
      if (scene?.id === 'huskBurns' && !c.story.trap?.lit) scene = null;
      if (scene?.id === 'coreDoor' && c.story.core !== 'carried') scene = null;
      for (const input of inputs) {
        if (input.kind === 'signal') {
          if (input.signal === 'buildTrap' && input.npc === 'ewan') build(c, out);
        } else if (input.kind === 'dawn') {
          if (c.story.trap?.lit) {
            c.story.trap.lit = false;
            out.push({ kind: 'toast', text: "The trap's fire has gone out. It can be lit again after dark." });
          }
        } else if (input.kind === 'sceneDone') {
          if (input.id === 'huskBurns' && scene?.id === 'huskBurns') {
            out.push({ kind: 'removeHusk', id: scene.husk });
            // A core drops only while the door is shut and none is about: a later burn is for its own sake.
            if (c.story.trap && c.story.core === null && !c.run.coreDoorOpen) c.story.core = { cell: c.story.trap.cell };
            c.story.trap = null;
            scene = null;
          } else if (input.id === 'coreDoor' && scene?.id === 'coreDoor') {
            out.push({ kind: 'coreDoor' });
            c.story.core = null;
            completeMission(c.people, 'kill', day);
            scene = null;
          }
        } else if (input.kind === 'use' && scene === null) {
          switch (input.use) {
            case 'trapSet':
              if (canSet(c)) {
                c.story.trap = { cell: c.player.cell, lit: false };
                c.story.items.traps -= 1;
              }
              break;
            case 'trapLight':
              if (canLight(c)) {
                c.story.trap!.lit = true;
                lureIn = 0;
                const at = trapCentre(c)!;
                out.push({ kind: 'sound', id: 'fire', at });
              }
              break;
            case 'coreTake':
              if (canTake(c)) {
                c.story.core = 'carried';
                out.push({ kind: 'sound', id: 'coreHum' });
              }
              break;
            case 'socket':
              if (canSocket(c)) {
                scene = { id: 'coreDoor' };
                out.push({ kind: 'scene', id: 'coreDoor', site: { socket: socketSite(c.world).spot } });
              }
              break;
            case 'swing':
              useSwing(c, out);
              break;
            default:
              break;
          }
        }
      }

      if (hasFlag(c.people, F.built)) completeMission(c.people, 'ready', day);

      // A lit trap: it burns a Husk in reach (a scene, then the Husk goes and the core drops), else it lures every few seconds.
      const at = trapCentre(c);
      if (at !== null && c.story.trap!.lit && scene === null) {
        const caught = huskInTrap(c, at);
        if (caught) {
          scene = { id: 'huskBurns', husk: caught.id };
          // `site` is where a core falls, passed only on the burn that drops one (the door shut, no core about). The cue
          // names the Husk, so the game hides this one while the scene plays, and the one it later removes.
          const trap = trapSpot(c.walls, c.story.trap!.cell);
          const drops = c.story.core === null && !c.run.coreDoorOpen;
          out.push({ kind: 'scene', id: 'huskBurns', site: drops ? { trap, site: trap } : { trap }, husk: caught.id });
        } else if (c.tp.phase === 'night' && lureIn <= 0) {
          lureIn = FIRE.lureEvery;
          out.push({ kind: 'lure', x: at.x, z: at.z, radius: FIRE.hear, nearest: true });
        }
      }

      // The game keeps Husks round a lit trap stepping, so a Husk lured from far off still arrives; told on change only.
      const burning = c.story.trap?.lit === true;
      if (burning !== watching) {
        watching = burning;
        out.push({ kind: 'watch', at: burning ? trapCentre(c) : null });
      }

      // The exit door answers to the one who has burnt a Husk and opened the way.
      if (c.player.cell === c.world.exit.cell) completeMission(c.people, 'exit', day);
    },

    uses(c): readonly StoryUse[] {
      const uses: StoryUse[] = [];
      if (scene !== null) return uses;
      const use = (kind: StoryUse['use'], at: { x: number; z: number }, prompt: string, verb: string, priority = USE_PRIORITY): void => {
        uses.push({ use: kind, x: at.x, z: at.z, reach: kind === 'swing' ? FIRE.swingReach : FIRE.useReach, priority, prompt, verb });
      };
      if (canSet(c)) use('trapSet', c.player, 'Set the trap here', 'set');
      if (canLight(c)) use('trapLight', trapCentre(c)!, 'Light the trap', 'light');
      if (canTake(c)) use('coreTake', cellCenter((c.story.core as { cell: number }).cell), "Take the Husk's core", 'take');
      if (canSocket(c)) use('socket', socketSite(c.world).at, 'Set the core in the socket', 'set');
      const target = swingIn > 0 ? null : swingTarget(c);
      if (target) use('swing', target, 'Swing the firebrand', 'swing', SWING_PRIORITY);
      return uses;
    },

    props(c): readonly PropView[] {
      const props: PropView[] = [];
      const { trap, core } = c.story;
      const { wall } = socketSite(c.world);
      const whispered = hasFlag(c.people, mission('whisper'));
      if (trap) props.push({ id: 'trap', state: trap.lit ? 'lit' : 'set', ...cellCenter(trap.cell), yaw: 0 });
      if (c.run.coreDoorOpen) props.push({ id: 'core', state: 'socketed', ...wall });
      else if (core === 'carried') props.push({ id: 'core', state: 'carried', x: c.player.x, z: c.player.z, yaw: c.player.yaw });
      else if (core) props.push({ id: 'core', state: 'loose', ...cellCenter(core.cell), yaw: 0 });
      // The socket is part of the door's plaque once the story has come to the fire; before it, nothing marks the wall.
      if (c.run.coreDoorOpen || whispered) props.push({ id: 'socket', state: c.run.coreDoorOpen ? 'filled' : 'empty', ...wall });
      return props;
    },

    hud(c) {
      return { items: itemsLine(c), target: fireTarget(c, targets) };
    },
  };
  return [beat];
}
