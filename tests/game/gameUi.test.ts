import { expect, test, vi } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { GameUi, type UiRun } from '../../src/game/gameUi';
import { livePeople, newPeople } from '../../src/people/state';

// GameUi's toasts, with the panels it builds stood in for: only the HUD is watched, for the toast each update hands it.

const fakes = vi.hoisted(() => {
  class Stub {
    constructor(..._args: unknown[]) {}
  }
  /** The HUD: the toast of every update, null for none. */
  class Hud {
    static last: Hud;
    readonly toasts: (string | null)[] = [];
    constructor() {
      Hud.last = this;
    }
    update(s: { toast: string | null }): void {
      this.toasts.push(s.toast);
    }
  }
  class Touch {
    setUse(): void {}
    setCrouched(): void {}
  }
  return { Stub, Hud, Touch };
});

vi.mock('../../src/ui/hud', async (orig) => ({ ...(await orig<object>()), Hud: fakes.Hud }));
vi.mock('../../src/ui/touchControls', async (orig) => ({ ...(await orig<object>()), TouchSource: fakes.Touch }));
vi.mock('../../src/ui/miniMap', async (orig) => ({ ...(await orig<object>()), MiniMap: fakes.Stub }));
vi.mock('../../src/ui/taskHud', async (orig) => ({ ...(await orig<object>()), TaskHud: fakes.Stub }));
vi.mock('../../src/ui/chartBoard', async (orig) => ({ ...(await orig<object>()), ChartBoardPanel: fakes.Stub }));
vi.mock('../../src/ui/journal', async (orig) => ({ ...(await orig<object>()), Journal: fakes.Stub }));
vi.mock('../../src/ui/exitPanel', async (orig) => ({ ...(await orig<object>()), ExitPanel: fakes.Stub }));
vi.mock('../../src/ui/dialogue', async (orig) => ({ ...(await orig<object>()), DialoguePanel: fakes.Stub }));
vi.mock('../../src/ui/overlays', async (orig) => ({ ...(await orig<object>()), PageOverlay: fakes.Stub, Fade: fakes.Stub, Blackout: fakes.Stub }));

const TP: TimePoint = { day: 1, phase: 'day', t: 10 };

/** A GameUi on a run that is only what its HUD update reads. */
function gameUi(): GameUi {
  const el = { append() {} };
  const uiRoot = { ownerDocument: { createElement: () => ({ ...el }) }, appendChild: <T>(c: T) => c };
  const run = {
    world: { code: [] }, memory: new MapMemory(), run: newRun(), people: livePeople(newPeople()),
    player: { yaw: 0, stamina: 1, crouched: false, sprintScale: 1 }, night: { hideMeter: () => null },
  } as unknown as UiRun;
  return new GameUi(uiRoot as unknown as HTMLElement, run, () => {}, () => {});
}

test('toasts raised in one frame all show, joined in the order raised; the next update has none', () => {
  const ui = gameUi(), hud = fakes.Hud.last;
  ui.notify('The vault door is grinding shut.');
  ui.notify('Runner test passed (debug)');
  ui.updateHud(TP);
  expect(hud.toasts).toEqual(['The vault door is grinding shut. · Runner test passed (debug)']);
  ui.updateHud(TP);
  expect(hud.toasts.at(-1)).toBeNull();
  // One toast alone reads as itself, and the same words raised twice in a frame are said once.
  ui.notify('Page 1/6');
  ui.updateHud(TP);
  ui.notify('Sound off');
  ui.notify('Sound off');
  ui.updateHud(TP);
  expect(hud.toasts.slice(-2)).toEqual(['Page 1/6', 'Sound off']);
});
