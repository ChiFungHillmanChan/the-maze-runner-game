import { expect, test } from 'vitest';
import { PieceLoader } from '../../src/audio/musicLoader';
import type { KV } from '../../src/core/save';
import { classifyRenderer, fallbackPreset, type Measured } from '../../src/render/gfx/auto';
import { GraphicsController } from '../../src/render/gfx/controller';
import { START_KEY } from '../../src/render/gfx/crashGuard';
import { GRAPHICS_KEY, loadGraphics, type Device, type Preset, type ReadonlyAutoRecord } from '../../src/render/gfx/settings';
import { PROBE_LOOK } from '../../src/render/gfx/probe';
import { PEOPLE_FAILED } from '../../src/render/kitLoad';
import { TESTING_LINE } from '../../src/ui/graphicsCard';
import { createGraphicsFlow, type FlowRun, type GraphicsFlow } from '../../src/ui/graphicsFlow';
import { RunEntry } from '../../src/ui/runEntry';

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

/** What main.ts wraps the probe in (the music's loading held while it measures: pieces.holdDuring); none by default. */
type ProbeWrap = (test: () => Promise<Measured[]>) => Promise<Measured[]>;

/**
 * A flow as main.ts builds it, on a desktop with an NVIDIA chip; `legacy` is the old Graphics row's choice. `guess` is
 * Auto's preset while nothing is measured: High by default, as the cases below were written; MAIN_GUESS is main.ts's.
 */
function rig(legacy: 'auto' | 'high' | 'low' = 'auto', guess: () => Preset = () => 'high', wrap: ProbeWrap = (t) => t()) {
  const kv = new FakeKV();
  const notices: string[] = [];
  const graphics = new GraphicsController(kv, loadGraphics(kv, desk, legacy, guess()), desk, guess, (t) => notices.push(t));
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
    probe: (signal) => wrap(() => new Promise<Measured[]>((answer) => probes.push({ signal, answer }))),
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

/** main.ts's guess for this chip on this desktop: the cautious fallback (R22s). */
const MAIN_GUESS = (): Preset => fallbackPreset(classifyRenderer(NVIDIA), desk);

/** A rig whose load test is running: armed, the people loaded, and the page has had its idle moment. */
async function testing(legacy: 'auto' | 'high' | 'low' = 'auto', guess?: () => Preset, wrap?: ProbeWrap) {
  const r = rig(legacy, guess, wrap);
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

/** The first-start card's Play, its run starting as main.ts's startRun does: the test still running stops first. */
function playOnCard(r: ReturnType<typeof rig>): void {
  r.flow.firstStart(() => r.flow.stopTests());
  r.card.play();
}

test('R22s: Play on the first start keeps what the test measured: High too slow and Medium part measured but fitting runs Medium, confirmed next load', async () => {
  const r = await testing('auto', MAIN_GUESS);
  playOnCard(r);
  expect(r.probes[0].signal.aborted).toBe(true);
  r.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 16, gpu: false, cut: true }]);
  await flush();
  expect(r.graphics.settings.auto).toEqual({
    renderer: NVIDIA, preset: 'medium', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 16, cut: true }], confirm: true, stopped: true, look: PROBE_LOOK,
  });
  expect(r.graphics.presetInForce()).toBe('medium');

  // Medium not yet measurable: High alone, too slow. The run is Low, not the device's guess, and the next load tests again.
  const slow = await testing('auto', MAIN_GUESS);
  playOnCard(slow);
  slow.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }]);
  await flush();
  expect(slow.graphics.settings.auto).toMatchObject({ preset: 'low', confirm: true });
  expect(slow.graphics.presetInForce()).toBe('low');
});

/**
 * main.ts's start of a run from a menu, with its own hops: the probe inside the music's hold (pieces.holdDuring, a
 * `.finally` more between the stop and the save), answering at once when stopped as runProbe does, and RunEntry's
 * build a painted frame after the click (here a task later: the browser's is a frame, then a task). The click's
 * gesture stops the measuring (flow.stopMeasuring), and the build is startRun's first lines (stopTests, runBuilding).
 * `seen` records, at the build, what it builds at: Auto's record, the preset in force, and the start mark.
 */
async function enterRig(part: Measured[], before?: (r: ReturnType<typeof rig>) => void) {
  const pieces = new PieceLoader([], () => Promise.reject(new Error('no pieces')));
  const r = rig('auto', MAIN_GUESS, (t) => pieces.holdDuring(t));
  before?.(r);
  r.flow.armLoadTest(true);
  r.settleQuiet();
  await flush();
  r.idle();
  r.probes[0].signal.addEventListener('abort', () => r.probes[0].answer(part)); // as runProbe: a stop answers at once
  const entry = new RunEntry({ show: () => {}, hide: () => {} }, (go) => void setTimeout(go, 0));
  const seen: { auto: unknown; preset: Preset; mark: string | null }[] = [];
  const go = (): void =>
    entry.enter(
      () => r.flow.stopMeasuring(),
      () => {
        seen.push({ auto: r.graphics.settings.auto, preset: r.graphics.presetInForce(), mark: r.mark() });
        r.flow.stopTests();
        r.flow.runBuilding();
      },
    );
  return { r, seen, go };
}

test('R22s (I1): Play stops the measuring at the click, so the record is saved before the run builds a painted frame later', async () => {
  const { r, seen, go } = await enterRig([{ preset: 'high', ms: 30, gpu: false }]);
  expect(r.mark()).toBe('test');
  r.flow.firstStart(go);
  r.card.play();
  expect(r.probes[0].signal.aborted).toBe(true); // stopped in the click itself
  expect(seen).toEqual([]); // the build waits for the cover's paint
  await flush();
  // The build saw the record (Low, asking to be confirmed), drew at it, and the test's mark already cleared by the
  // test's own end, so the run's mark replaced nothing of the test's.
  expect(seen).toEqual([{ auto: { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }], confirm: true, stopped: true, look: PROBE_LOOK }, preset: 'low', mark: null }]);
  expect(r.mark()).toBe('auto');
  expect(r.flow.testing).toBeNull();
  r.page.isHidden = true;
  r.flow.visibilityChanged();
  r.page.isHidden = false;
  r.flow.visibilityChanged();
  expect(r.probes.length).toBe(1); // ended and cancelled: no test starts under the run
});

test('R22s (I1): New Game or Continue past the card while a load test runs: the same, the record saved before the build', async () => {
  // A later load: the first run done, and Auto's record of another look of the test (stale), so the load tests again.
  const stale = { renderer: NVIDIA, preset: 'high' as const, measured: [{ preset: 'high' as const, ms: 9 }] };
  const { r, seen, go } = await enterRig([{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 16, gpu: false, cut: true }], (x) => {
    x.graphics.markFirstRunDone();
    x.graphics.setAuto(stale);
  });
  expect(r.graphics.presetInForce()).toBe('high'); // the stale record stands meanwhile
  r.flow.firstStart(go); // no card: it goes at once
  expect(r.card.shows).toBe(0);
  await flush();
  expect(seen).toEqual([{
    auto: { renderer: NVIDIA, preset: 'medium', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 16, cut: true }], confirm: true, stopped: true, look: PROBE_LOOK },
    preset: 'medium',
    mark: null,
  }]);
});

test('R22s (I2): a confirming load test stopped by Play confirms nothing: the record still asks, so the next load tests again', async () => {
  const asked = { renderer: NVIDIA, preset: 'low' as const, measured: [{ preset: 'high' as const, ms: 30 }], confirm: true as const, stopped: true as const, look: PROBE_LOOK };
  const r = rig('auto', MAIN_GUESS);
  r.graphics.setAuto(asked); // last load's stopped test
  r.flow.armLoadTest(true);
  r.settleQuiet();
  await flush();
  r.idle();
  r.flow.stopTests();
  r.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }]);
  await flush();
  expect(r.graphics.settings.auto).toEqual(asked);
});

test('R22s: Play before the test measured anything saves nothing, and the run takes the cautious fallback, one under the cap', async () => {
  const r = await testing('auto', MAIN_GUESS);
  expect(r.graphics.presetInForce()).toBe('medium'); // the title, before any test has answered: under the discrete cap, High
  playOnCard(r);
  r.probes[0].answer([]);
  await flush();
  expect(r.graphics.settings.auto).toBeNull(); // the next load tests again
  expect(r.graphics.presetInForce()).toBe('medium');
});

test('R22s: the first-start card up while a hidden page stops the load test part-way says it tested this computer so far, and picked for now; the next load\'s finished test says it tested it', async () => {
  const r = await testing('auto', MAIN_GUESS);
  r.flow.firstStart(() => {});
  expect(r.card.text).toBe(TESTING_LINE);
  r.page.isHidden = true;
  r.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 16, gpu: false, cut: true }]);
  await flush();
  expect(r.graphics.settings.auto).toMatchObject({ preset: 'medium', confirm: true, stopped: true });
  expect(r.card.text).toBe(`We tested this computer so far: ${CHIP}. We picked Medium for now.`);
  // Another chip's stopped record is not this computer's: nothing measured here.
  const other = rig();
  other.graphics.setAuto({ renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', preset: 'low', measured: [{ preset: 'low', ms: 30, cut: true }], confirm: true, stopped: true, look: PROBE_LOOK });
  other.flow.armLoadTest(false);
  other.flow.firstStart(() => {});
  expect(other.card.text).toMatch(/^We couldn't test this computer yet, so we picked \w+ for now\.$/);
  // The next load: the card says so far until its confirming test, finished, says it tested and picked.
  const saved = { renderer: NVIDIA, preset: 'medium' as const, measured: [{ preset: 'high' as const, ms: 30 }, { preset: 'medium' as const, ms: 16, cut: true as const }], confirm: true as const, stopped: true as const, look: PROBE_LOOK };
  expect(r.graphics.settings.auto).toEqual(saved);
  const before = rig('auto', MAIN_GUESS);
  before.graphics.setAuto(saved);
  before.flow.armLoadTest(false);
  before.flow.firstStart(() => {});
  expect(before.card.text).toBe(`We tested this computer so far: ${CHIP}. We picked Medium for now.`);
  const next = rig('auto', MAIN_GUESS);
  next.graphics.setAuto(saved);
  next.flow.armLoadTest(true);
  next.settleQuiet();
  await flush();
  next.idle();
  next.flow.firstStart(() => {});
  expect(next.card.text).toBe(TESTING_LINE);
  next.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 16, gpu: false }]);
  await flush();
  expect(next.graphics.settings.auto?.stopped).toBeUndefined();
  expect(next.card.text).toBe(`We tested this computer: ${CHIP}. We picked Medium.`);
});

test('R22s: a hidden page stopping the load test keeps what it measured, and it is not run again when shown; with nothing measured it is (R22f)', async () => {
  const r = await testing('auto', MAIN_GUESS);
  r.page.isHidden = true;
  r.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }]);
  await flush();
  expect(r.graphics.settings.auto).toMatchObject({ preset: 'low', confirm: true });
  expect(r.title.status).toBe('');
  r.page.isHidden = false;
  r.flow.visibilityChanged();
  expect(r.probes.length).toBe(1);
});

test('R22s: only the load test keeps a stop\'s measurements: Test again stopped part-way, or a test a lost context stopped, saves nothing', async () => {
  const part: Measured[] = [{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 9, gpu: true, cut: true }];
  // Test again, Settings closed while it measures (R18d): the record it started from stands, never a worse one.
  const r = rig();
  r.flow.armLoadTest(false);
  r.run = new FakeRun();
  r.settings.isOpen = true;
  const first = r.flow.testAgain();
  r.settleQuiet();
  await flush();
  r.probes[0].answer([{ preset: 'high', ms: 8, gpu: true }]);
  await first;
  const high = r.graphics.settings.auto;
  expect(high?.preset).toBe('high');
  const closed = r.flow.testAgain();
  await flush();
  r.settings.isOpen = false;
  r.flow.settingsClosed();
  r.probes[1].answer(part);
  await closed;
  expect(r.graphics.settings.auto).toEqual(high);
  // Test again with the page hidden part-way: the same.
  r.settings.isOpen = true;
  const hidden = r.flow.testAgain();
  await flush();
  r.page.isHidden = true;
  r.probes[2].answer(part);
  await hidden;
  expect(r.graphics.settings.auto).toEqual(high);

  // The load test that Test again joined, stopped by closing Settings: nothing saved, as before.
  const j = await testing('auto', MAIN_GUESS);
  j.settings.isOpen = true;
  const joined = j.flow.testAgain();
  await flush();
  j.settings.isOpen = false;
  j.flow.settingsClosed();
  expect(j.probes[0].signal.aborted).toBe(true);
  j.probes[0].answer(part);
  await joined;
  expect(j.graphics.settings.auto).toBeNull();

  // The load test stopped by a lost context (R18c): its Low, unmeasured, stands (R18j).
  const l = await testing('auto', MAIN_GUESS);
  l.flow.context.lost();
  l.probes[0].answer(part);
  await flush();
  expect(l.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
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

test('R22s (review 2, N3): a loss, then a load test Play stopped, then a loss: the loss\'s Low stands through the stop, so the second loss in a row is the test failing', async () => {
  /** A load whose test starts from `prior`, the record the last load saved, and is now measuring. */
  const load = async (prior: ReadonlyAutoRecord | null) => {
    const r = rig();
    if (prior !== null) r.graphics.setAuto({ ...prior, measured: [...prior.measured] });
    r.flow.armLoadTest(true);
    r.settleQuiet();
    await flush();
    r.idle();
    expect(r.mark()).toBe('test');
    return r;
  };
  const one = await load(null);
  one.flow.context.lost();
  const loss = one.graphics.settings.auto;
  expect(loss).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true });
  // Load 2: Play with High measured too slow and Medium part measured but fitting. The loss's Low stands, as on main,
  // where a stop saved nothing: the run draws Low, not Medium right after a loss.
  const two = await load(loss);
  two.flow.stopMeasuring();
  two.probes[0].answer([{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 16, gpu: false, cut: true }]);
  await flush();
  expect(two.graphics.settings.auto).toEqual(loss);
  expect(two.graphics.presetInForce()).toBe('low');
  // Load 3 loses it again: the second in a row. Low, unmeasured, asking no more.
  const three = await load(two.graphics.settings.auto);
  three.flow.context.lost();
  expect(three.graphics.settings.auto).toEqual({ renderer: NVIDIA, preset: 'low', measured: [] });
  expect(three.mark()).toBeNull();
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
