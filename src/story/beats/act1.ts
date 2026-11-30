import { CONFIG } from '../../config';
import type { World } from '../../core/world';
import { cellCenter, worldToCell } from '../../core/grid';
import { isYard } from '../../core/sectors';
import { CAST, type NpcId } from '../../people/cast';
import { runnerStatusOn } from '../../people/runner';
import { CHART_BOARD, COURSE } from '../../people/runnerPlaces';
import { SPECIALS, applyTrust, hasFlag, setFlag, specialNews, type TrustChange } from '../../people/state';
import type { Beat, Pt, StoryCtx, StoryCue, StoryInput } from '../beat';
import { routePoints } from '../escort';
import { F, GATE_PAIRS, GATE_SCENES, mission, type SceneId } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { cleanName, suggestName } from '../names';
import {
  crossedGate, firstRunRoute, firstRunSeconds, gatesShutIn, insideGate, type FirstRunRoute, type GateLine,
} from '../sites';
import { aim, gateTarget, personTarget, targetSlot } from '../targets';
import { earlyFlash, fastPass, passScenes } from '../testHooks';

// Act 1's beats (Phase 4, beats 3 to 6): the first night, finding your place among the duties, the gate blocks, the
// runner test's story (Phase 3 runs the test itself), your name and the first run. A beat reads the story's flags and
// the frame's inputs, and says what it wants through cues. What must outlive a save lives in flags; what only matters
// while a scene or a walk is under way (a scene already cued, the last step's position) lives in the closure of
// makeAct1Beats, so it is fresh for every run.

/** Flag: the test's intro has been cued, so a reload on the same day does not play it again. */
const TEST_INTRO = 'test.intro';
/** A step longer than this many metres is a jump (a scene's hand-back, a debug move), never a walk through a gate. */
const JUMP = 3;
/** Metres inside the gate's opening where Mara waits to take you on the first run. */
const MARA_BACK = 2.5;
/** Mara's special's flag, as `applyTrust` sets it. */
const SPECIAL_MARA = 'special.mara';
/** The flag a talk sets when a duty is worked: `duty.<npc>`. */
const DUTY = 'duty.';

const CAST_IDS: ReadonlySet<string> = new Set(CAST.map((d) => d.id));

const MARA_REACHED = 'That is the first landmark. Remember how it looks, and keep an eye on your map. Now we turn back.';
const MARA_TOO_LATE = 'Too late to take you out and back before the gates close. Go out on your own tomorrow, and I will hear how it went.';

type RunState = 'idle' | 'scene' | 'guiding' | 'over' | 'done';

/** What the beats share while a run is under way. */
interface Memo {
  /** Which part of the name flow is under way: the flash is playing, or the entry is up. */
  naming: 'scene' | 'entry' | null;
  /** The welcome scene follows the name: the flash came with the test's pass. */
  welcomeAfter: boolean;
}

const dayOf = (c: StoryCtx): number => c.tp.day;
const flagsOf = (c: StoryCtx): Record<string, number> => c.people.story.flags;
const isDone = (c: StoryCtx, id: Parameters<typeof mission>[0]): boolean => hasFlag(c.people, mission(id));
const sceneDone = (inputs: readonly StoryInput[], id: SceneId): boolean => inputs.some((i) => i.kind === 'sceneDone' && i.id === id);
const near = (p: Pt, q: Pt, reach: number): boolean => Math.hypot(p.x - q.x, p.z - q.z) <= reach;

/** The way a gate faces out into the maze, as a yaw. */
const outYaw = (g: GateLine): number => Math.atan2(g.out.x, -g.out.z);

/** The gate's opening, facing out into the maze: the scenes' `gate` anchor. */
function gateSpot(g: GateLine): { x: number; z: number; yaw: number } {
  const at = insideGate(g, 0);
  return { x: at.x, z: at.z, yaw: outYaw(g) };
}

/** One toast for the live specials these trust changes unlocked: the same words Phase 2's talks and duties show (specialNews). */
function specialToast(changes: readonly (TrustChange | null)[], out: StoryCue[]): void {
  const news = specialNews(changes);
  if (news.length > 0) out.push({ kind: 'toast', text: news.join(' ') });
}

/** Beat 3: on the first night, as the Husks rise, the scene plays; its end is the night survived. */
function firstNightBeat(): Beat {
  let cued = false;
  return {
    id: 'act1.firstNight',
    step(c, inputs, out) {
      if (isDone(c, 'night1')) return;
      if (sceneDone(inputs, 'firstNight')) {
        completeMission(c.people, 'night1', dayOf(c));
        return;
      }
      if (!cued && c.tp.day === 1 && c.tp.phase === 'night' && c.tp.t >= CONFIG.NIGHTS.riseAt) {
        cued = true;
        out.push({ kind: 'scene', id: 'firstNight' });
      }
    },
  };
}

/** The people a duty has worked beside so far (`duty.<npc>`, a bandage's patient among them). */
const partnersOf = (c: StoryCtx): string[] =>
  Object.keys(flagsOf(c)).filter((f) => f.startsWith(DUTY) && CAST_IDS.has(f.slice(DUTY.length))).map((f) => f.slice(DUTY.length));

/** The duty partners, each once (Bram has two duties), and what working beside each is, for the guide's step. */
export const PLACE_WORK: readonly { npc: NpcId; work: string }[] = [
  { npc: 'bram', work: 'farm or cut wood' },
  { npc: 'tamsin', work: 'cook at the cookhouse' },
  { npc: 'juno', work: 'pick herbs or bandage at the healer' },
  { npc: 'ewan', work: 'build at the workshop' },
  { npc: 'fen', work: 'look after the goats' },
];

/**
 * Beat 4: three different duty partners earn your place. For the guide while it is open: the nearest partner not yet
 * worked beside who stands in the Yard, and the step says what to do with them and how many are done.
 */
function placeBeat(): Beat {
  const placeAt = targetSlot('place');
  const shown = { x: 0, z: 0, label: '', mission: 'place' as const, step: '' };
  return {
    id: 'act1.place',
    step(c) {
      if (isDone(c, 'place')) return;
      if (partnersOf(c).length >= CONFIG.STORY.placePartners) completeMission(c.people, 'place', dayOf(c));
    },
    hud(c) {
      // By day only: work stops for the night, so the card keeps the plain objective then.
      if (c.tp.phase !== 'day' || missionStatus('place', flagsOf(c), dayOf(c)) !== 'open') return {};
      const done = partnersOf(c);
      let work: string | null = null, nearest = Infinity;
      for (const p of PLACE_WORK) {
        if (done.includes(p.npc) || !personTarget(c, p.npc, placeAt)) continue;
        const d = Math.hypot(placeAt.x - c.player.x, placeAt.z - c.player.z);
        if (d >= nearest) continue;
        nearest = d;
        work = p.work;
        shown.x = placeAt.x;
        shown.z = placeAt.z;
        shown.label = placeAt.label;
      }
      if (work === null) return {};
      const count = Math.min(done.length, CONFIG.STORY.placePartners);
      shown.step = `Work beside ${shown.label}: ${work} (${count} / ${CONFIG.STORY.placePartners} people)`;
      return { target: shown };
    },
  };
}

/**
 * Beat 4's blocks: until you are a runner, crossing out through an open gate in day or dusk brings a pair to turn you back.
 * The four pairs take turns; each costs `rule` trust with both, at most once a day with each (applyTrust counts `rule`
 * once a day). An older build marked each charge with a `block.<npc>` flag: a save that holds them loads, and they are
 * ignored.
 */
function gateBeat(): Beat {
  let prev: Pt | null = null;
  let waiting: { scene: SceneId; line: GateLine } | null = null;
  return {
    id: 'act1.gates',
    step(c, inputs, out) {
      const now = { x: c.player.x, z: c.player.z };
      const from = prev;
      prev = now;
      if (waiting) {
        if (!sceneDone(inputs, waiting.scene)) return;
        out.push({ kind: 'place', spot: insideGate(waiting.line, CONFIG.GATES.placeIn) });
        waiting = null;
        prev = null;
        return;
      }
      if (!from || runnerStatusOn(c.runner, dayOf(c)) !== 'none') return;
      if (c.tp.phase !== 'day' && c.tp.phase !== 'dusk') return;
      if (Math.hypot(now.x - from.x, now.z - from.z) > JUMP) return;
      const line = crossedGate(from, now);
      if (!line) return;
      const turn = c.story.gateBlocks % GATE_SCENES.length;
      const scene = GATE_SCENES[turn];
      const changes = GATE_PAIRS[turn].map((id) => applyTrust(c.people, id, 'rule', dayOf(c)));
      c.story.gateBlocks++;
      waiting = { scene, line };
      out.push({ kind: 'scene', id: scene, site: { gate: gateSpot(line) } });
      specialToast(changes, out);
    },
  };
}

/** Beat 5: Mara's intro at the post, the pass, and the pass Phase 3 recorded without one (Alt+T, an old save). */
function testBeat(memo: Memo): Beat {
  /** For the guide: Mara, then the start post, written afresh in place (story/targets). */
  const testAt = targetSlot('test');
  return {
    id: 'act1.test',
    step(c, inputs, out) {
      const day = dayOf(c);
      // Only the first pass tells the story; a rerun's pass plays nothing. Act on the pass before the runner block does.
      for (const i of inputs) {
        if (i.kind !== 'test' || i.e.kind !== 'pass') continue;
        if (fastPass(i.e)) setFlag(c.people, F.fast, day);
        if (!completeMission(c.people, 'test', day)) continue;
        const scenes = passScenes(c.story.name !== null);
        if (scenes[0] === 'nameFlash') startFlash(memo, out, true);
        else out.push({ kind: 'scene', id: scenes[0], site: { site: COURSE.post } });
      }
      // The runner block alone: the pass is on record, so the mission is done, with no scene.
      // Nobody leaves the test unnamed: with no scene to play, the entry alone asks.
      if (c.runner.passedOn !== null && completeMission(c.people, 'test', day) && c.story.name === null && memo.naming === null) {
        memo.naming = 'entry';
        out.push({ kind: 'nameEntry', suggestion: suggestName(c.seed) });
      }
      if (hasFlag(c.people, F.test) && !hasFlag(c.people, TEST_INTRO) && missionStatus('test', flagsOf(c), day) === 'open') {
        setFlag(c.people, TEST_INTRO, day);
        out.push({ kind: 'scene', id: 'testIntro', site: { site: COURSE.post } });
      }
    },
    /** For the guide while the test is open: Mara, who sets it, then the start post where it is run. */
    hud(c) {
      if (missionStatus('test', flagsOf(c), dayOf(c)) !== 'open') return {};
      const target = hasFlag(c.people, F.test) ? aim(testAt, COURSE.post.x, COURSE.post.z, 'start line') : personTarget(c, 'mara', testAt);
      return target ? { target } : {};
    },
  };
}

/** Cues the name flash, if it is not under way, and says whether the welcome follows the name. */
function startFlash(memo: Memo, out: StoryCue[], welcomeAfter: boolean): void {
  if (welcomeAfter) memo.welcomeAfter = true;
  if (memo.naming !== null) return;
  memo.naming = 'scene';
  out.push({ kind: 'scene', id: 'nameFlash' });
}

/** Beat 5's name: the flash (early, at a sprint into anything in the base, or with the pass), the entry, then the welcome. */
function nameBeat(memo: Memo): Beat {
  return {
    id: 'act1.name',
    step(c, inputs, out) {
      for (const i of inputs) {
        if (i.kind === 'sceneDone' && i.id === 'nameFlash' && memo.naming === 'scene') {
          memo.naming = 'entry';
          out.push({ kind: 'nameEntry', suggestion: suggestName(c.seed) });
        } else if (i.kind === 'named') {
          const name = cleanName(i.name);
          if (name === null) {
            if (memo.naming === 'entry') out.push({ kind: 'nameEntry', suggestion: suggestName(c.seed) });
            continue;
          }
          c.story.name = name;
          setFlag(c.people, F.named, dayOf(c));
          memo.naming = null;
          if (memo.welcomeAfter) {
            memo.welcomeAfter = false;
            const here = c.poses.filter((p) => p.onStage && p.id !== 'mara' && isYard(worldToCell(p.x, p.z))).map((p) => p.id);
            out.push({ kind: 'scene', id: 'welcome', site: { crowd: here, site: { x: COURSE.wallX, z: COURSE.line, yaw: Math.PI / 2 } } }); // the course's finish, fixed
          }
        }
      }
      const early = !isDone(c, 'test') && c.runner.passedOn === null && earlyFlash(c.story.name !== null, inputs);
      if (early) startFlash(memo, out, false);
    },
  };
}

/** The first run's way: the route, the out-and-back points a guide walks, the landmark, and where Mara waits for you. */
interface FirstRunWay {
  route: FirstRunRoute;
  /** The guide's two legs: out to the landmark, then back to the gate. Each is one array for good, so the game sees no change. */
  out: readonly Pt[];
  back: readonly Pt[];
  landmark: Pt;
  seconds: number;
  /** Just inside her gate, MARA_BACK m in: the guide's place for her while she waits. */
  maraAt: Pt;
}

/** The first run's way, worked out once a day and a world; null, kept so, when the world has none (firstRunRoute). */
interface RouteCache {
  world: World;
  day: number;
  way: FirstRunWay | null;
}

/** Beat 6 (C12) and Pell's board: Mara waits at the gate, takes you out to the first landmark and back; or, a day late, your own return counts. */
function firstRunBeat(): Beat {
  /** For the guide: Mara at her gate, the landmark, the gate again, written afresh in place (story/targets). */
  const runAt = targetSlot('firstrun');
  let state: RunState = 'idle';
  let stateDay = 0;
  let reached = false;
  let wasIn: boolean | null = null;
  let cache: RouteCache | null = null;

  const routeFor = (c: StoryCtx): FirstRunWay | null => {
    if (cache && cache.world === c.world && cache.day === dayOf(c)) return cache.way;
    const route = firstRunRoute(c.world, c.walls);
    const there = route ? routePoints(route.cells) : [];
    const way = route && {
      route, out: there, back: there.slice(0, -1).reverse(),
      landmark: cellCenter(route.cells[route.cells.length - 1]), seconds: firstRunSeconds(route), maraAt: insideGate(route.gate, MARA_BACK),
    };
    cache = { world: c.world, day: dayOf(c), way };
    return way;
  };
  /** The run is Mara's to give today: you are on your first day out, and it is not done. */
  const offered = (c: StoryCtx): boolean =>
    runnerStatusOn(c.runner, dayOf(c)) === 'first' && missionStatus('firstrun', flagsOf(c), dayOf(c)) === 'open';

  return {
    id: 'act1.firstRun',
    step(c, inputs, out) {
      const day = dayOf(c);
      if (stateDay !== day) {
        stateDay = day;
        state = 'idle';
        reached = false;
      }
      const entered = wasIn === false && c.player.inBase;
      wasIn = c.player.inBase;
      if (missionStatus('firstrun', flagsOf(c), day) !== 'open') return;
      const status = runnerStatusOn(c.runner, day);
      if (status === 'runs') {
        // The rota sends Mara elsewhere from now on: your own next return from the maze is the run.
        if (entered) completeMission(c.people, 'firstrun', day);
        return;
      }
      if (status !== 'first') return;
      if (state === 'idle' && inputs.some((i) => i.kind === 'signal' && i.signal === 'firstRun' && i.npc === 'mara')) {
        const r = routeFor(c);
        // With no way to the landmark she cannot take you either: the run falls to your own return, as when it is late.
        if (r && c.tp.phase === 'day' && r.seconds + CONFIG.FIRST_RUN.margin <= gatesShutIn(c.tp)) {
          state = 'scene';
          out.push({ kind: 'scene', id: 'firstRun', site: { gate: gateSpot(r.route.gate) } });
        } else {
          out.push({ kind: 'say', who: 'mara', text: MARA_TOO_LATE });
        }
      }
      if (state === 'scene' && sceneDone(inputs, 'firstRun')) state = 'guiding';
      if (state !== 'guiding') return;
      const way = routeFor(c);
      if (c.tp.phase !== 'day' || !way) {
        state = 'over';
        return;
      }
      if (!reached && near(c.player, way.landmark, CONFIG.FIRST_RUN.reach)) {
        reached = true;
        out.push({ kind: 'say', who: 'mara', text: MARA_REACHED });
      }
      if (reached && entered) {
        state = 'done';
        completeMission(c.people, 'firstrun', day);
        const had = hasFlag(c.people, SPECIAL_MARA);
        applyTrust(c.people, 'mara', 'storyStep', day);
        // P4-X15: the guided run is the deed her `route` special names, so it unlocks it if trust has not.
        if (!had) {
          setFlag(c.people, SPECIAL_MARA, day);
          out.push({ kind: 'toast', text: SPECIALS.mara!.label });
        }
      }
    },
    stage(c) {
      const way = offered(c) ? routeFor(c) : null;
      if (!way) return [];
      if (state === 'guiding') return [{ id: 'mara', role: { kind: 'guide', route: reached ? way.back : way.out } }];
      const waits = state === 'scene' || (state === 'idle' && c.tp.phase === 'day' && c.tp.t < CONFIG.FIRST_RUN.waitUntil);
      if (!waits) return [];
      const g = way.route.gate;
      const at = insideGate(g, MARA_BACK);
      return [{ id: 'mara', role: { kind: 'hold', spot: { x: at.x, z: at.z, yaw: outYaw(g) } } }];
    },
    /** For the guide: Mara waiting at her gate, then the landmark she leads to, then that gate again on the way back. */
    hud(c) {
      const way = offered(c) ? routeFor(c) : null;
      if (!way) return {};
      if (state === 'guiding') {
        return { target: reached ? gateTarget(way.route.gate, runAt) : aim(runAt, way.landmark.x, way.landmark.z, 'first landmark') };
      }
      if (state !== 'idle' || c.tp.phase !== 'day' || c.tp.t >= CONFIG.FIRST_RUN.waitUntil) return {};
      const at = way.maraAt;
      return { target: aim(runAt, at.x, at.z, 'Mara') };
    },
  };
}

/** Pell's board: she walks you to the Chart House board, and the board opens once you stand within reach of it. */
function boardBeat(): Beat {
  let since: number | null = null;
  return {
    id: 'act1.board',
    step(c, inputs, out) {
      if (inputs.some((i) => i.kind === 'signal' && i.signal === 'board')) since = dayOf(c);
      if (since === null) return;
      if (since !== dayOf(c) || c.tp.phase !== 'day') {
        since = null;
        return;
      }
      if (c.talking === null && near(c.player, CHART_BOARD, CONFIG.MAP.boardReach)) {
        since = null;
        out.push({ kind: 'board' });
      }
    },
    stage() {
      return since === null ? [] : [{ id: 'pell', role: { kind: 'guide', route: [{ x: CHART_BOARD.x, z: CHART_BOARD.z }] } }];
    },
  };
}

export function makeAct1Beats(): Beat[] {
  const memo: Memo = { naming: null, welcomeAfter: false };
  return [firstNightBeat(), placeBeat(), gateBeat(), testBeat(memo), nameBeat(memo), firstRunBeat(), boardBeat()];
}
