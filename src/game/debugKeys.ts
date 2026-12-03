import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import type { GameClock, TimePoint } from '../core/clock';
import type { RunState } from '../core/rules';
import type { PeopleSim } from '../people/sim';
import { SCENE_IDS } from '../story/ids';
import type { SceneCall } from '../story/scene';
import { DEBUG_CONTROLS } from '../ui/controls';
import { nextDawnCycle, nextWaveJump, type DebugOverlay } from '../ui/debug';
import type { GameUi } from './gameUi';
import type { NightFlow } from './nightFlow';
import type { PlayerState } from './player';
import { dawnCrossed, type FlowEvent } from './runFlow';
import { debugScream } from './scream';

/**
 * Where the debug B key puts the clock: the runners back (CONFIG.RUNNERS.back s into a day), where the maze music's
 * speed-up begins. Today's while the day is short of it, else the next day's, so it never steps back in time.
 */
export function runnersBackJump(tp: TimePoint): TimePoint {
  const back = CONFIG.RUNNERS.back;
  return { day: tp.phase === 'day' && tp.t < back ? tp.day : tp.day + 1, phase: 'day', t: back };
}

/** Exactly what the debug keys touch of a run (?debug=1). */
export interface DebugHost {
  readonly clock: Pick<GameClock, 'timePoint' | 'jumpTo' | 'wakeAtDawn'>;
  readonly run: Pick<RunState, 'pages'>;
  readonly night: Pick<NightFlow, 'god' | 'debugSpawn'>;
  readonly player: PlayerState;
  readonly audio: Pick<AudioEngine, 'scream' | 'setMaster'>;
  readonly ui: Pick<GameUi, 'notify' | 'toggleMapReveal'>;
  readonly people: Pick<PeopleSim, 'everyoneHome'>;
  /** Game seconds per real second (Game.timeScale). */
  setTimeScale(scale: number): void;
  /** A turning point of the run, through runFlow (Game.flow): the dawn a jump crossed or landed on. */
  flow(e: FlowEvent): void;
  /** Collected pages leave the world, and the exit dials light once every page is held. */
  syncPages(): void;
  openCoreDoor(): void;
  /** The Settings' volume, which unmuting goes back to. */
  volume(): number;
  /** The runners' shortcuts, on the run's own runner block and people (Game), not the people's sim. */
  readonly runnerDebug: {
    /** A pass of the runner test today, at its time limit (becomeRunner): a map now, a runner from tomorrow. */
    passTest(): void;
    /** The rescue's forecast (grantForecast 'rescue'): the deepest there is. */
    fullForecast(): void;
    /** Ivo dies today (killNpc): out of the base from RUNNERS.back, and off the rota from tomorrow. */
    loseIvo(): void;
  };
  /** The cutscene player (game/cutscene): a scene played waits its turn, as the story's do. */
  readonly cutscene: { play(c: SceneCall): void };
  /** The story, once there is one to step: completes the next open mission and says which. Read at each press. */
  story?: { nextMission(): string };
  /** The dev god mode (game/fly), a dev build only: each says what it did. */
  fly?: { toggle(): string; toggleClear(): string };
}

/** Registers the run's debug keys (DEBUG_CONTROLS) on `debug`. */
export function addDebugKeys(debug: DebugOverlay, host: DebugHost): void {
  const { clock, run, night, player, audio, ui, people } = host;
  // The digits pick replies in a talk, so the time keys need Alt (ruling C6).
  debug.addKey('Alt+1', DEBUG_CONTROLS['Alt+1'], () => host.setTimeScale(1));
  debug.addKey('Alt+2', DEBUG_CONTROLS['Alt+2'], () => host.setTimeScale(10));
  debug.addKey('Alt+3', DEBUG_CONTROLS['Alt+3'], () => host.setTimeScale(60));
  debug.addKey('N', DEBUG_CONTROLS['N'], () => {
    const from = clock.timePoint(), to = nextWaveJump(from);
    if (!to) return;
    clock.jumpTo(to);
    const crossed = dawnCrossed(from, to); // that dawn's own cycle is the one saved (M4)
    if (crossed !== null) host.flow({ kind: 'dawn', cycle: crossed });
  });
  // D alone strafes right, so the dawn jump needs Alt (Option).
  debug.addKey('Alt+D', DEBUG_CONTROLS['Alt+D'], () => {
    const cycle = nextDawnCycle(clock.timePoint());
    if (cycle === null) return;
    clock.wakeAtDawn(cycle);
    host.flow({ kind: 'dawn', cycle });
  });
  // To the music's speed-up, as N jumps: a dawn it crosses comes through the flow.
  debug.addKey('B', DEBUG_CONTROLS['B'], () => {
    const from = clock.timePoint(), to = runnersBackJump(from);
    clock.jumpTo(to);
    const crossed = dawnCrossed(from, to);
    if (crossed !== null) host.flow({ kind: 'dawn', cycle: crossed });
  });
  debug.addKey('P', DEBUG_CONTROLS['P'], () => {
    run.pages.fill(true);
    host.syncPages();
    ui.notify(`Page ${CONFIG.PAGES}/${CONFIG.PAGES} (debug)`);
  });
  debug.addKey('O', DEBUG_CONTROLS['O'], () => host.openCoreDoor());
  debug.addKey('Alt+R', DEBUG_CONTROLS['Alt+R'], () => (debug.reveal = !debug.reveal)); // R centres the journal map (ruling R12)
  debug.addKey('Alt+M', DEBUG_CONTROLS['Alt+M'], () => ui.toggleMapReveal());
  debug.addKey('G', DEBUG_CONTROLS['G'], () => ui.notify(`God mode ${(night.god = !night.god) ? 'on' : 'off'}`));
  // P alone grants the pages.
  debug.addKey('Alt+P', DEBUG_CONTROLS['Alt+P'], () =>
    ui.notify(`Everyone stays in the base: ${(people.everyoneHome = !people.everyoneHome) ? 'on' : 'off'}`));
  debug.addKey('H', DEBUG_CONTROLS['H'], () => ui.notify(night.debugSpawn(player, clock.timePoint())));
  debug.addKey('K', DEBUG_CONTROLS['K'], () => {
    const c = debugScream(player);
    audio.scream(c.pos, c);
  });
  let muted = false;
  debug.addKey('Alt+V', DEBUG_CONTROLS['Alt+V'], () => {
    audio.setMaster((muted = !muted) ? 0 : host.volume());
    ui.notify(`Sound ${muted ? 'off' : 'on'}`);
  });
  // The runners' shortcuts (Game's runnerDebug), each saying what it did.
  const { runnerDebug } = host;
  debug.addKey('Alt+T', DEBUG_CONTROLS['Alt+T'], () => {
    runnerDebug.passTest();
    ui.notify('Runner test passed (debug)');
  });
  debug.addKey('Alt+Y', DEBUG_CONTROLS['Alt+Y'], () => {
    runnerDebug.fullForecast();
    ui.notify(`The full forecast: ${CONFIG.MAP.forecast.rescue} nights ahead (debug)`);
  });
  debug.addKey('Alt+L', DEBUG_CONTROLS['Alt+L'], () => {
    runnerDebug.loseIvo();
    ui.notify('Ivo is lost for good (debug)');
  });
  // The story's: Alt+C plays the next scene in the story's order, round and round (every scene is written), and Alt+X
  // steps the missions.
  let nextScene = 0;
  debug.addKey('Alt+C', DEBUG_CONTROLS['Alt+C'], () => {
    const id = SCENE_IDS[nextScene];
    nextScene = (nextScene + 1) % SCENE_IDS.length;
    host.cutscene.play({ id });
    ui.notify(`Scene: ${id} (debug)`);
  });
  debug.addKey('Alt+X', DEBUG_CONTROLS['Alt+X'], () => ui.notify(host.story ? host.story.nextMission() : 'No story to step yet (debug)'));
  // The dev god mode: fly anywhere through the walls, and see the whole maze. Not in a production build.
  const { fly } = host;
  if (fly) {
    debug.addKey('V', DEBUG_CONTROLS['V'], () => ui.notify(fly.toggle()));
    debug.addKey('Alt+F', DEBUG_CONTROLS['Alt+F'], () => ui.notify(fly.toggleClear()));
  }
}
