import { expect, test } from 'vitest';
import type { KV } from '../../src/core/save';
import type { Measured } from '../../src/render/gfx/auto';
import { GraphicsController } from '../../src/render/gfx/controller';
import { START_KEY } from '../../src/render/gfx/crashGuard';
import { GRAPHICS_KEY, loadGraphics, type Device } from '../../src/render/gfx/settings';
import { PROBE_LOOK } from '../../src/render/gfx/probe';
import { PEOPLE_FAILED } from '../../src/render/kitLoad';
import { TESTING_LINE } from '../../src/ui/graphicsCard';
import { createGraphicsFlow, type FlowRun, type GraphicsFlow } from '../../src/ui/graphicsFlow';

// The graphics test's orchestration as stage 0 put it in main.ts, pinned in Node: a real GraphicsController on an
// in-memory store, and by hand the rest: when the people have loaded (quiet), the page's idle moments and timers, and
// what the probe measured.

const desk: Device = { touch: false, shortSide: 1080 };
/** A discrete chip on a desktop: Auto's cap and its guess are High. */
const NVIDIA = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const CHIP = 'NVIDIA GeForce RTX 3060';

class FakeKV implements KV {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}

class FakeRun implements FlowRun {
  calls: string[] = [];
  readonly view = { resize: (): void => void this.calls.push('resize') };
  stop(): void {
    this.calls.push('stop');
  }
  start(): void {
    this.calls.push('start');
  }
}

/** The title's status line, as TitleScreen keeps it: clearStatus clears only its own text. */
class FakeTitle {
  status = '';
  setStatus(text: string): void {
    this.status = text;
  }
  clearStatus(text: string): void {
    if (this.status === text) this.status = '';
  }
}

class FakeCard {
  isOpen = false;
  text = '';
  shows = 0;
  play: () => void = () => {};
  change: () => void = () => {};
  show(text: string, play: () => void, change: () => void): void {
    this.shows++;
    this.isOpen = true;
    this.text = text;
    this.play = play;
    this.change = change;
  }
  setText(text: string): void {
    this.text = text;
  }
  hide(): void {
    this.isOpen = false;
  }
}

class FakeOverlay {
  calls: string[] = [];
  reload: (() => void) | null = null;
  lost(): void {
    this.calls.push('lost');
  }
  restored(): void {
    this.calls.push('restored');
  }
  gaveUp(reload: () => void): void {
    this.calls.push('gaveUp');
    this.reload = reload;
  }
}

class FakeSettings {
  isOpen = false;
  opened: string[] = [];
  open(tab: 'graphics'): void {
    this.opened.push(tab);
    this.isOpen = true;
  }
}

class FakePage {
  isHidden = false;
  unlocks = 0;
  reloads = 0;
  hidden(): boolean {
    return this.isHidden;
  }
  exitPointerLock(): void {
    this.unlocks++;
  }
  reload(): void {
    this.reloads++;
  }
}

/** Every promise callback due now has run. */
const flush = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/** A flow as main.ts builds it, on a desktop with an NVIDIA chip; `legacy` is the old Graphics row's choice. */
function rig(legacy: 'auto' | 'high' | 'low' = 'auto') {
  const kv = new FakeKV();
  const notices: string[] = [];
  const graphics = new GraphicsController(kv, loadGraphics(kv, desk, legacy, 'high'), desk, () => 'high', (t) => notices.push(t));
  let settle!: () => void;
  const quiet = new Promise<void>((done) => (settle = done));
  const probes: { signal: AbortSignal; answer(m: Measured[]): void }[] = [];
  const idles: { fn: () => void; timeout: number }[] = [];
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const title = new FakeTitle();
  const card = new FakeCard();
  const overlay = new FakeOverlay();
  const settings = new FakeSettings();
  const page = new FakePage();
  const logs: string[] = [];
  const covers: boolean[] = [];
  const r = {
    kv, graphics, notices, probes, idles, timers, title, card, overlay, settings, page, logs, covers,
    run: null as FakeRun | null,
    standing: null as string | null,
    settleQuiet: (): void => settle(),
    /** Runs the idle callbacks waiting now. */
    idle: (): void => {
      for (const i of idles.splice(0)) i.fn();
    },
    mark: (): string | null => kv.getItem(START_KEY),
    flow: null as unknown as GraphicsFlow,
  };
  r.flow = createGraphicsFlow({
    kv, graphics, rendererName: NVIDIA, chip: CHIP, device: desk, legacyQuality: legacy,
    probe: (signal) => new Promise<Measured[]>((answer) => probes.push({ signal, answer })),
    quiet, title, card, overlay, settings, page,
    testCover: (on) => void covers.push(on),
    run: () => r.run,
    idle: (fn, timeout) => void idles.push({ fn, timeout }),
    later: (fn, ms) => {
      const t = { fn, ms, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
    standingLine: () => r.standing,
    log: (line) => logs.push(line),
  });
  return r;
}

/** A rig whose load test is running: armed, the people loaded, and the page has had its idle moment. */
async function testing(legacy: 'auto' | 'high' | 'low' = 'auto') {
  const r = rig(legacy);
  r.flow.armLoadTest(true);
  r.settleQuiet();
  await flush();
  r.idle();
  return r;
}

test('the load test starts once quiet has settled and the page has had its idle moment, marked as the test', async () => {
  const r = rig();
  r.flow.armLoadTest(true);
  await flush();
  expect(r.idles).toEqual([]); // the people are still loading
  r.settleQuiet();
  await flush();
  expect(r.idles.map((i) => i.timeout)).toEqual([2000]); // an idle moment, or 2 s at the latest (R22c)
  expect(r.probes.length).toBe(0);
  expect(r.mark()).toBeNull();
  r.idle();
  expect(r.mark()).toBe('test');
  expect(r.title.status).toBe(TESTING_LINE);
  expect(r.probes.length).toBe(1);
  expect(r.flow.testing).toBeInstanceOf(Promise);

  // Not armed (no test planned, or the benchmark's page): the people loading and the idle moment start nothing.
  const off = rig();
  off.flow.armLoadTest(false);
  off.settleQuiet();
  await flush();
  off.idle();
  expect(off.probes.length).toBe(0);
  expect(off.mark()).toBeNull();
  expect(off.flow.testing).toBeNull();
});

test('a hidden page waits to be shown; a test the hiding stopped before it measured runs again once shown (R22f)', async () => {
  const r = rig();
  r.page.isHidden = true;
  r.flow.armLoadTest(true);
  r.settleQuiet();
  await flush();
  r.idle();
  expect(r.probes.length).toBe(0);
  r.flow.visibilityChanged(); // still hidden
  expect(r.probes.length).toBe(0);
  r.page.isHidden = false;
  r.flow.visibilityChanged();
  expect(r.probes.length).toBe(1);
  // Hidden while it measures: it stops with nothing measured, which does not count.
  r.page.isHidden = true;
  r.probes[0].answer([]);
  await flush();
  expect(r.mark()).toBeNull();
  expect(r.title.status).toBe(TESTING_LINE); // still to answer
  expect(r.graphics.settings.auto).toBeNull();
  r.page.isHidden = false;
  r.flow.visibilityChanged();
  expect(r.probes.length).toBe(2);
  expect(r.mark()).toBe('test');
  // Nothing measured with the page shown is an answer: it has ended, and a later showing starts nothing.
  r.probes[1].answer([]);
  await flush();
  expect(r.title.status).toBe('');
  r.flow.visibilityChanged();
  expect(r.probes.length).toBe(2);
});

test('when it ends, the mark and the line go, the card names the pick, and the standing line comes back', async () => {
  const r = await testing();
  r.flow.firstStart(() => {});
  expect(r.card.text).toBe(TESTING_LINE);
  const measured: Measured[] = [
    { preset: 'high', ms: 20, gpu: true },
    { preset: 'medium', ms: 9, gpu: true },
  ];
  r.probes[0].answer(measured);
  await flush();
  expect(r.mark()).toBeNull();
  expect(r.title.status).toBe('');
  expect(r.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'medium', measured, look: PROBE_LOOK });
  expect(r.card.text).toBe(`We tested this computer: ${CHIP}. We picked Medium.`);
  expect(r.logs).toEqual(['graphics test measured: high 20.00 ms (graphics chip), medium 9.00 ms (graphics chip)']);
  expect(r.flow.testing).toBeNull();

  // The people failed to load meanwhile: the test's line had replaced theirs, and theirs comes back.
  const f = await testing();
  f.standing = PEOPLE_FAILED;
  f.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await flush();
  expect(f.title.status).toBe(PEOPLE_FAILED);
});

test('busyprobe: the dev log line says each chip time\'s k, the draws a frame it was measured at, so a calibration reads it from a first start; the saved record keeps none of it', async () => {
  const r = await testing();
  r.flow.firstStart(() => {});
  r.probes[0].answer([
    { preset: 'high', ms: 17.08, gpu: true, k: 1 },
    { preset: 'medium', ms: 5.95, gpu: true, k: 2 },
  ]);
  await flush();
  expect(r.logs).toEqual(['graphics test measured: high 17.08 ms (graphics chip) (k 1), medium 5.95 ms (graphics chip) (k 2)']);
  expect(r.graphics.settings.auto?.measured).toEqual([{ preset: 'high', ms: 17.08, gpu: true }, { preset: 'medium', ms: 5.95, gpu: true }]);
});

test('a run starting stops it: the signal aborts and the load test is cancelled', async () => {
  const r = await testing();
  r.flow.stopTests();
  expect(r.probes[0].signal.aborted).toBe(true);
  r.flow.runBuilding();
  expect(r.mark()).toBe('auto'); // the run's own mark replaces the test's
  r.probes[0].answer([]); // stopped before it measured anything
  await flush();
  expect(r.mark()).toBe('auto'); // the test's end leaves the run's mark alone
  expect(r.graphics.settings.auto).toBeNull(); // nothing saved: the next load tests again
  expect(r.logs).toEqual(['graphics test measured: nothing (stopped)']);
  expect(r.flow.testing).toBeNull();
  r.page.isHidden = true;
  r.flow.visibilityChanged();
  r.page.isHidden = false;
  r.flow.visibilityChanged();
  expect(r.probes.length).toBe(1); // cancelled: this session tests no more by itself

  // Before the people have loaded: it never starts.
  const early = rig();
  early.flow.armLoadTest(true);
  early.flow.stopTests();
  early.settleQuiet();
  await flush();
  early.idle();
  expect(early.probes.length).toBe(0);
  expect(early.mark()).toBeNull();
});

test('a context lost during it charges it (R18j): Auto is Low and unmeasured, in doubt (compilehole item 4: the next load tests again), the mark is cleared, the restore lowers nothing more', async () => {
  const r = await testing();
  r.flow.context.lost();
  expect(r.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
  expect(r.mark()).toBeNull();
  expect(r.probes[0].signal.aborted).toBe(true);
  expect(r.overlay.calls).toEqual(['lost']);
  expect(r.page.unlocks).toBe(1);
  r.probes[0].answer([]);
  await flush();
  expect(r.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
  // Nothing is measured while the context is lost: Test again settles with no probe.
  r.settings.isOpen = true;
  await r.flow.testAgain();
  expect(r.probes.length).toBe(1);
  r.flow.context.restored();
  expect(r.overlay.calls).toEqual(['lost', 'restored']);
  expect(r.notices).toEqual(['Graphics restarted at Low.']);
  expect(r.graphics.presetInForce()).toBe('low');
  expect(r.graphics.loweredThisSession()).toBe(false);

  // On the old row's High, which a charged loss leaves alone: it restarts at High, and the next loss is the session's first.
  const h = await testing('high');
  h.flow.context.lost();
  expect(h.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
  h.flow.context.restored();
  expect(h.notices).toEqual(['Graphics restarted at High.']);
  expect(h.graphics.presetInForce()).toBe('high');
  h.flow.context.lost();
  h.flow.context.restored();
  expect(h.graphics.presetInForce()).toBe('medium');
  expect(h.graphics.settings.choice).toBe('high'); // the session's first loss is for this session only (R22j)
});

test('compilehole item 4: a context lost in the load test that confirms a first loss (the second in a row) is the test failing: Low, unmeasured, asking no more; another chip\'s first loss is a first', async () => {
  const twice = async (prior: { renderer: string; preset: 'low'; measured: []; confirm: true }) => {
    const r = rig();
    r.graphics.setAuto(prior); // what the last load's loss saved
    r.flow.armLoadTest(true);
    r.settleQuiet();
    await flush();
    r.idle();
    expect(r.mark()).toBe('test');
    r.flow.context.lost();
    return r;
  };
  const again = await twice({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
  expect(again.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [] });
  expect(again.mark()).toBeNull();
  const other = await twice({ renderer: 'another chip', preset: 'low', measured: [], confirm: true });
  expect(other.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
});

test('a context lost with no test marked charges nothing: the run stops under the cover, then draws a preset lower; given up, Reload reloads', () => {
  const r = rig();
  r.flow.armLoadTest(false);
  r.run = new FakeRun();
  r.flow.context.lost();
  expect(r.graphics.settings.auto).toBeNull();
  expect(r.run.calls).toEqual(['stop']);
  expect(r.page.unlocks).toBe(1);
  r.flow.context.gaveUp();
  expect(r.overlay.calls).toEqual(['lost', 'gaveUp']);
  r.overlay.reload?.();
  expect(r.page.reloads).toBe(1);
  r.flow.context.restored();
  expect(r.overlay.calls).toEqual(['lost', 'gaveUp', 'restored']);
  expect(r.run.calls).toEqual(['stop', 'start']);
  expect(r.graphics.presetInForce()).toBe('medium');
  expect(r.notices).toEqual(['Graphics restarted at Medium.']);
});

test("pagehide during it clears its mark; after 30 drawn frames of a run, the run's", async () => {
  const r = await testing();
  expect(r.mark()).toBe('test');
  r.flow.pageHiding();
  expect(r.mark()).toBeNull();

  const s = rig();
  s.flow.armLoadTest(false);
  for (let i = 0; i < 10; i++) s.graphics.frame(1 / 60); // drawn before the run was built: not the run's
  s.flow.stopTests();
  s.flow.runBuilding();
  s.flow.runBuilt();
  for (let i = 0; i < 29; i++) s.graphics.frame(1 / 60);
  s.flow.pageHiding();
  expect(s.mark()).toBe('auto'); // 29 frames: it may yet hang
  expect(s.timers[1].cancelled).toBe(false); // timers[0] is the flow's one wait for quiet
  s.graphics.frame(1 / 60);
  s.flow.pageHiding();
  expect(s.mark()).toBeNull();
  expect(s.timers[1].cancelled).toBe(true);
});

test("a run's mark clears START_OK_MS after it is built, or when it closes before then; a build under way keeps it", () => {
  const r = rig();
  r.flow.armLoadTest(false);
  r.flow.runBuilding();
  r.flow.runBuilt();
  expect(r.timers.map((t) => t.ms)).toEqual([10_000, 10_000]); // the wait for quiet (one for the flow), then the run's mark
  r.timers[1].fn();
  expect(r.mark()).toBeNull();
  r.flow.runBuilding();
  r.flow.runBuilt();
  r.flow.runClosed();
  expect(r.mark()).toBeNull();
  expect(r.timers[2].cancelled).toBe(true);
  // Closed with no built run's timer pending (a build that threw): the mark stays for runFailed to deal with.
  r.flow.runBuilding();
  r.flow.runClosed();
  expect(r.mark()).toBe('auto');
});

test('Test again waits for quiet, stops the run, measures, resizes the same run and starts it; closing Settings stops it', async () => {
  const r = rig();
  r.flow.armLoadTest(false);
  const run = new FakeRun();
  r.run = run;
  r.settings.isOpen = true;
  const done = r.flow.testAgain();
  await flush();
  expect(r.probes.length).toBe(0); // the people are still loading
  expect(run.calls).toEqual([]);
  r.settleQuiet();
  await flush();
  expect(run.calls).toEqual(['stop']);
  expect(r.probes.length).toBe(1);
  expect(r.mark()).toBeNull(); // only the load's test is marked
  r.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await done;
  expect(run.calls).toEqual(['stop', 'resize', 'start']);
  expect(r.graphics.settings.auto?.preset).toBe('high');

  // Closing Settings while it measures stops it; the run, still open, draws again.
  const again = r.flow.testAgain();
  await flush();
  expect(r.probes.length).toBe(2);
  r.settings.isOpen = false;
  r.flow.settingsClosed();
  expect(r.probes[1].signal.aborted).toBe(true);
  r.probes[1].answer([]);
  await again;
  expect(run.calls).toEqual(['stop', 'resize', 'start', 'stop', 'resize', 'start']);
  expect(r.graphics.settings.auto?.preset).toBe('high'); // a stopped test saves nothing

  // A run closed while it measured is neither resized nor started.
  r.settings.isOpen = true;
  const third = r.flow.testAgain();
  await flush();
  r.run = new FakeRun();
  r.probes[2].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await third;
  expect(run.calls.slice(6)).toEqual(['stop']);
  expect(r.run.calls).toEqual([]);

  // Settings closed while the people loaded: nothing is measured.
  const late = rig();
  late.settings.isOpen = true;
  const waiting = late.flow.testAgain();
  late.settings.isOpen = false;
  late.flow.settingsClosed();
  late.settleQuiet();
  await waiting;
  expect(late.probes.length).toBe(0);

  // During the load's test: closing Settings does not stop it, and Test again joins it.
  const load = await testing();
  load.flow.settingsClosed();
  expect(load.probes[0].signal.aborted).toBe(false);
  load.settings.isOpen = true;
  const joined = load.flow.testAgain();
  await flush();
  expect(load.probes.length).toBe(1);
  load.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await joined;
  expect(load.graphics.settings.auto?.preset).toBe('high');
});

test('the first start shows the card until Play, which marks the first run done and goes', () => {
  const r = rig();
  r.flow.armLoadTest(true);
  let went = 0;
  r.flow.firstStart(() => went++);
  expect(r.card.isOpen).toBe(true);
  expect(r.card.text).toBe(TESTING_LINE); // the load's test is still to answer
  expect(went).toBe(0);
  r.card.change();
  expect(r.settings.opened).toEqual(['graphics']);
  r.card.play();
  expect(went).toBe(1);
  expect(r.card.isOpen).toBe(false);
  expect(r.graphics.settings.firstRunDone).toBe(true);
  expect((JSON.parse(r.kv.getItem(GRAPHICS_KEY)!) as { firstRunDone: boolean }).firstRunDone).toBe(true);
  r.flow.firstStart(() => went++);
  expect(went).toBe(2);
  expect(r.card.shows).toBe(1);

  // The old Graphics row's High, carried over and never tested, is kept; changed in Settings over the card, it is the player's.
  const k = rig('high');
  k.flow.armLoadTest(false);
  k.flow.firstStart(() => {});
  expect(k.card.text).toBe("We couldn't test this computer yet. We kept your earlier choice: High.");
  k.graphics.choose('low');
  k.flow.settingsClosed();
  expect(k.card.text).toBe("We couldn't test this computer yet. You chose Low.");
});

test('a context loss that lowers the preset while the first-start card is up leaves the card naming the new preset', () => {
  const r = rig('high');
  r.flow.armLoadTest(false);
  r.flow.firstStart(() => {});
  expect(r.card.text).toBe("We couldn't test this computer yet. We kept your earlier choice: High.");
  r.flow.context.lost();
  r.flow.context.restored(); // the session's first loss: one preset lower for this session only
  expect(r.graphics.presetInForce()).toBe('medium');
  expect(r.card.text).toBe("We couldn't test this computer yet. We kept your earlier choice: High. Right now it runs at Medium.");
});

test('a build that throws lowers one preset, clears the mark and returns the build-failed notice, not "last time"', () => {
  const r = rig('high');
  r.flow.armLoadTest(false);
  r.flow.stopTests();
  r.flow.runBuilding();
  expect(r.mark()).toBe('high');
  expect(r.flow.runFailed()).toBe("The run couldn't be set up, so graphics are now Medium. Try again.");
  expect(r.graphics.settings.choice).toBe('medium');
  expect(r.mark()).toBeNull();
});

test("a software chip with the old row's High: the card keeps High and says it runs at Low", async () => {
  const r = rig('high');
  r.graphics.capSession('low'); // main.ts does this on a software chip (R22k)
  r.flow.firstStart(() => {});
  expect(r.card.text).toBe(TESTING_LINE);
  r.flow.armLoadTest(true);
  r.settleQuiet();
  await flush();
  r.idle();
  r.probes[0].answer([]); // a software chip is never measured
  await flush();
  expect(r.graphics.settings.choice).toBe('high');
  expect(r.card.text).toBe("We couldn't test this computer yet. We kept your earlier choice: High. Right now it runs at Low.");
});

/** The flow's one wait for quiet, which gives up after QUIET_TIMEOUT_MS: its first timer, set as it was built. */
const quietTimer = (r: ReturnType<typeof rig>) => (r.timers[0]?.ms === 10_000 && !r.timers[0].cancelled ? r.timers[0] : undefined);

test('a kit that never arrives still gets the load test, 10 s in (Review Focus 4)', async () => {
  const r = rig();
  r.flow.armLoadTest(true);
  await flush();
  expect(r.idles).toEqual([]); // quiet has not settled
  const timer = quietTimer(r);
  expect(timer).toBeDefined();
  timer!.fn(); // 10 s pass and the people have still not loaded
  await flush();
  expect(r.idles.map((i) => i.timeout)).toEqual([2000]);
  r.idle();
  expect(r.mark()).toBe('test');
  expect(r.probes.length).toBe(1);

  // The people loading first clears the wait.
  const q = rig();
  q.flow.armLoadTest(true);
  q.settleQuiet();
  await flush();
  expect(quietTimer(q)).toBeUndefined();
  expect(q.idles.length).toBe(1);
});

test('Test again waits for quiet no longer than 10 s', async () => {
  const r = rig();
  r.flow.armLoadTest(false);
  const run = new FakeRun();
  r.run = run;
  r.settings.isOpen = true;
  const done = r.flow.testAgain();
  await flush();
  expect(r.probes.length).toBe(0);
  quietTimer(r)!.fn(); // the people never loaded
  await flush();
  expect(run.calls).toEqual(['stop']);
  expect(r.probes.length).toBe(1);
  r.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await done;
  expect(run.calls).toEqual(['stop', 'resize', 'start']);
});

test('Test again covers the Settings panel while it measures, and uncovers it after, even when the test throws (M18)', async () => {
  const r = rig();
  r.flow.armLoadTest(false);
  r.run = new FakeRun();
  r.settleQuiet();
  r.settings.isOpen = true;
  const done = r.flow.testAgain();
  await flush();
  expect(r.covers).toEqual([true]); // up while it measures
  r.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await done;
  expect(r.covers).toEqual([true, false]);

  // Settings closed while the people loaded: nothing measures, so nothing is covered.
  const late = rig();
  late.settings.isOpen = true;
  const waiting = late.flow.testAgain();
  late.settings.isOpen = false;
  late.settleQuiet();
  await waiting;
  expect(late.covers).toEqual([]);

  // The test throws (the run's stop does): the cover still comes off.
  const t = rig();
  t.flow.armLoadTest(false);
  const run = new FakeRun();
  run.stop = () => {
    throw new Error('boom');
  };
  t.run = run;
  t.settleQuiet();
  t.settings.isOpen = true;
  await expect(t.flow.testAgain()).rejects.toThrow('boom');
  expect(t.covers).toEqual([true, false]);
});

test('once the 10 s are up, Test again measures at once, and the load test has no wait of its own (one deadline)', async () => {
  const r = rig();
  r.flow.armLoadTest(true);
  expect(r.timers.map((t) => t.ms)).toEqual([10_000]); // one wait for both, set as the flow was built
  quietTimer(r)!.fn();
  await flush();
  r.run = new FakeRun();
  r.settings.isOpen = true;
  const timers = r.timers.length;
  const done = r.flow.testAgain();
  await flush();
  expect(r.probes.length).toBe(1); // measuring now, not another 10 s on
  expect(r.timers.length).toBe(timers); // and no timer of its own
  r.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await done;
});

test('autostamp: a re-measure of a stale record writes the new stamp; one that is stopped writes nothing and leaves the stale record', async () => {
  const stale = { renderer: NVIDIA, preset: 'high' as const, measured: [{ preset: 'high' as const, ms: 9 }] };
  const a = rig();
  a.graphics.setAuto(stale);
  a.flow.armLoadTest(true);
  a.settleQuiet();
  await flush();
  a.idle();
  a.probes[0].answer([{ preset: 'high', ms: 9, gpu: true }]);
  await flush();
  expect(a.graphics.settings.auto).toMatchObject({ preset: 'high', look: PROBE_LOOK });
  expect(a.mark()).toBeNull();

  const b = rig();
  b.graphics.setAuto(stale);
  b.flow.armLoadTest(true);
  b.settleQuiet();
  await flush();
  b.idle();
  b.flow.stopTests(); // a run began
  b.probes[0].answer([]);
  await flush();
  expect(b.graphics.settings.auto).toEqual(stale); // as for a new chip: tried again next load, the pick stands meanwhile
  expect(b.graphics.settings.auto).not.toHaveProperty('look');
});

test('autostamp: Test again stamps the record it writes', async () => {
  const r = rig();
  r.flow.armLoadTest(false);
  r.run = new FakeRun();
  r.settings.isOpen = true;
  const done = r.flow.testAgain();
  r.settleQuiet();
  await flush();
  r.probes[0].answer([{ preset: 'high', ms: 9, gpu: true }]);
  await done;
  expect(r.graphics.settings.auto).toMatchObject({ preset: 'high', look: PROBE_LOOK });
});
