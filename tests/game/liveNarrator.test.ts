import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { LiveNarrator, STILL_AFTER, type NarratorLog } from '../../src/game/liveNarrator';
import type { StepFrame } from '../../src/game/system';
import { appendEntry, entryAt, newDev, type LogKind, type PatchNote } from '../../src/story/devlog';
import { GAP } from '../../src/story/liveLines';

// The live narrator in a run (S19): what it hears, when it speaks, and what it leaves alone.

function rig(start = tpAt(1, '13:00')) {
  const dev = newDev();
  const st = { tp: start, busy: false, pending: 0, piece: false };
  const heard: ((k: LogKind, s?: string, p?: string) => void)[] = [];
  const said: { id: string; text: string }[] = [];
  const player = { x: 0, z: 0 };
  const log: NarratorLog = {
    dev, stage: () => 'b', onBuild: null,
    logEvent: (kind, subject, place) => {
      appendEntry(dev, entryAt(dev, st.tp, kind, subject, place));
      for (const f of heard) f(kind, subject, place);
    },
    onEvent: (fn) => (heard.push(fn), () => heard.splice(heard.indexOf(fn), 1)),
  };
  const n = new LiveNarrator({
    seed: 9, log, player, busy: () => st.busy, pieceActive: () => st.piece, todos: () => [], nameOf: (s) => s.toUpperCase(),
    voice: {
      get pending() { return st.pending; },
      sayCue: (id, text) => {
        said.push({ id: id!, text });
        appendEntry(dev, entryAt(dev, st.tp, 'said', id!, 'b')); // DevVoice logs each line it begins
      },
    },
  });
  const step = (tp: TimePoint, jumped = false): void => {
    st.tp = tp;
    n.step({ dt: 1 / 60, tp, jumped, input: {} as StepFrame['input'], player: {} as StepFrame['player'], target: null });
  };
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 10); i++) n.draw(0.1, 0.1);
  };
  return { dev, st, n, log, said, step, run, player };
}

describe('the live narrator', () => {
  test('climbing gets a live line at once', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('wall', 'site1');
    r.run(0.1);
    expect(r.said.map((s) => s.id)[0]).toMatch(/^live\.(climbStart|offscript)\.1\.\d$/);
  });

  test('a duty worked names the person', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('talk', 'mara', 'duty');
    r.run(0.1);
    expect(r.said[0]?.id).toMatch(/^live\.duty\.1\./);
  });

  test('nothing during a talk or with the dev\'s own lines queued; said after', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.st.busy = true;
    r.log.logEvent('maze');
    r.run(2);
    expect(r.said).toEqual([]);
    r.st.busy = false;
    r.st.pending = 1;
    r.run(1);
    expect(r.said).toEqual([]);
    r.st.pending = 0;
    r.run(0.1);
    expect(r.said).toHaveLength(1);
  });

  test('no reaction while a set piece is in play (S20): the piece has the floor', () => {
    const r = rig();
    r.st.piece = true;
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('maze');
    r.run(2);
    expect(r.said).toEqual([]);
  });

  test('standing still is noticed, once', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.run(STILL_AFTER + GAP + 1);
    expect(r.said.some((s) => s.id.startsWith('live.still.'))).toBe(true);
  });

  test("a build's notes are read out after its own lines", () => {
    const r = rig(tpAt(1, '21:00'));
    r.step(tpAt(1, '21:00'));
    const note = { day: 1, build: 1, lines: [{ id: 'patch.shortcut', text: 'x', mine: true, rule: 'P3' }] } as unknown as PatchNote;
    r.log.onBuild?.(note, []);
    r.step(tpAt(1, '21:00'));
    expect(r.said.map((s) => s.id)).toContain('fix.P3');
  });

  test('a night without sleep gets the not-asleep line; a slept night the morning after', () => {
    const r = rig(tpAt(1, '21:30'));
    r.step(tpAt(1, '21:30'));
    r.run(0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.rest\./);
    r.step(tpAt(1, '22:40'));
    r.run(GAP + 0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.notAsleep\./);
    r.step(tpAt(2, '06:00'), true);
    r.player.x += 1; // awake and moving (standing still would be its own line)
    r.run(GAP + 0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.goodnight\./);
  });

  test('a night slept on the bedroll gets the morning-after line: the wake is at dawn, before the day (browser 2026-12-05)', () => {
    const r = rig(tpAt(1, '22:40'));
    r.step(tpAt(1, '22:40'));
    r.run(GAP + 0.1);
    r.step(tpAt(1, '22:50')); // the not-asleep line asks, inside the gap: it waits...
    // Clock.wakeAtDawn(cycle): Sleep until dawn wakes to the dawn of the same day number (the day turns after the dawn).
    r.step({ day: 1, phase: 'dawn', t: 0 }, true);
    r.player.x += 1;
    r.run(GAP + 0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.goodnight\./);
    // ...and the dawn running on past 05:30 is not a night stayed up: no "it stayed up all night".
    r.step(tpAt(1, '05:45'));
    r.player.x += 1;
    r.run(GAP + 0.1);
    r.step(tpAt(1, '05:55'));
    r.player.x += 1;
    r.run(GAP + 0.1);
    r.run(3 * GAP);
    // ...and nothing the night asked before the sleep is said the morning after: no "it's not asleep", no "stayed up".
    const after = r.said.slice(r.said.findIndex((l) => l.id.startsWith('nightlife.goodnight.')) + 1).map((l) => l.id);
    expect(after.filter((id) => /^nightlife\.(notAsleep|stillUp|dawnUp)\./.test(id))).toEqual([]);
  });

  test('the ignored TODO is logged at its give-up', () => {
    const r = rig(tpAt(2, '07:00'));
    const n = new LiveNarrator({
      seed: 1, log: r.log, player: r.player, busy: () => false, todos: () => ['todo.2.a'], nameOf: (s) => s,
      voice: { pending: 0, sayCue: (id) => void appendEntry(r.dev, entryAt(r.dev, r.st.tp, 'said', id!, 'b')) },
    });
    const at = (hhmm: string): void => {
      r.st.tp = tpAt(2, hhmm);
      n.step({ dt: 1 / 60, tp: r.st.tp, jumped: false, input: {} as StepFrame['input'], player: {} as StepFrame['player'], target: null });
      for (let i = 0; i < 500; i++) n.draw(0.1, 0.1);
    };
    for (const t of ['07:00', '10:00', '13:00', '16:00', '19:00', '20:00']) at(t);
    expect(r.dev.log.filter((e) => e.kind === 'ignored').map((e) => e.subject)).toEqual(['todo.2.a']);
  });
});
