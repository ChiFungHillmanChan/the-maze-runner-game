import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { rngFor, type Rng } from '../../src/core/rng';
import { DevVoice, type VoiceHost } from '../../src/game/devVoice';
import type { StepFrame } from '../../src/game/system';
import { saidTemplate, type DuskExtra } from '../../src/story/devLines';
import { appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { Heard, lineKey, readHeard } from '../../src/story/heard';
import type { HumanityStage } from '../../src/story/humanity';
import { LivePicker, type Want } from '../../src/story/liveLines';
import { pieceLine } from '../../src/story/pieceIds';
import { LIVE_TRIGGERS } from '../../src/story/script/s19live';
import { S20 } from '../../src/story/script/s20';
import { dayTodos } from '../../src/story/todos';

// The owner's rule (2026-12-26): in one game the dev never says a line twice; only a New Game lets it be said again. A
// game goes on through catches, Continue and Reinstall. Here whole games are played at random through the real choosers
// and the real voice, and what was said is read back from the log.

const EVENTS: readonly (readonly [LogKind, string?])[] = [
  ['climb', 'a3'], ['climb', 'b2'], ['jump'], ['jumpgap', 'x'], ['talk', 'rook'], ['talk', 'kit'], ['talk', 'dace'], ['hithusk', 'remy'],
  ['sleep'], ['breakdoor', 'pell'], ['truck'], ['sunset'], ['stack'], ['callright', 'cass'], ['vault', '0'], ['journal'], ['map'], ['pause'],
];
const STAGES: readonly HumanityStage[] = ['b', 'o', 's', 'k'];

/** One start of a game (a New Game's or a Reinstall's), played for `days` days; every line begun is put in `said`. */
function play(rng: Rng, heard: Heard, said: { text: string; id: string; day: number }[], start: number, days: number): Heard {
  const dev: DevSave = newDev();
  let tp: TimePoint = tpAt(1, '12:00'), stage: HumanityStage = 'b', real = 0, memory = heard;
  const host = (): VoiceHost => ({
    seed: rng.int(1e6), heard: memory, timePoint: () => tp,
    log: { dev, logEvent: (kind, subject, place) => void appendEntry(dev, entryAt(dev, tp, kind, subject, place)), stage: () => stage, onBuild: null },
    caption: { show: () => {}, hide: () => {}, showSystem: () => {}, hideSystem: () => {}, dispose: () => {} },
    slip: { show: () => {}, step: () => {}, dispose: () => {} },
    instantText: () => true, veiled: () => false, captioning: () => false, test: () => start, waited: () => 0,
  });
  const extra = (): DuskExtra => (rng.next() < 0.5 ? { cut: 'kit', cutWarn: 'pell' } : {});
  let voice = new DevVoice(host()), picker = new LivePicker(rng.int(1e6));
  voice.duskExtra = extra;
  const step = (to: TimePoint): void => {
    tp = to;
    voice.step({ dt: 1, tp, jumped: false, input: {} as StepFrame['input'], player: {} as StepFrame['player'], target: null });
    for (let i = 0; i < 40; i++) voice.draw(1, 1);
    real += 40;
  };
  for (let day = 1; day <= days; day++) {
    stage = STAGES[Math.min(3, Math.floor((day + rng.int(3)) / 3))]!;
    for (const hour of ['06:01', '09:00', '12:14', '12:16', '12:31', '15:00', '17:59', '18:01', '20:58', '20:59', '21:01', '23:59', '00:01', '03:00', '05:01']) {
      if (day === 1 && hour < '12:14' && hour > '05:59') continue;
      const [kind, subject] = rng.pick(EVENTS);
      appendEntry(dev, entryAt(dev, tp, kind, subject));
      step(tpAt(day, hour));
      const c = { dev, seed: 5, stage, nameOf: (s: string) => s, heard: memory };
      const wants: Want[] = [
        { kind: 'react', trigger: rng.pick(LIVE_TRIGGERS) },
        { kind: 'prompt', todo: rng.pick(dayTodos(day)), rung: rng.pick(['ask', 'rephrase', 'done'] as const) },
      ];
      for (const w of wants) picker.offer(w, real);
      const l = picker.next(real, c, day, false);
      if (l) voice.sayCue(l.id, l.text, l.fills);
      const id = rng.pick(Object.keys(S20) as (keyof typeof S20)[]);
      const piece = pieceLine(memory, 7, stage, id, rng.pick(Object.keys(S20[id])));
      if (piece) voice.sayCue(piece.id, piece.text, piece.fills);
      if (rng.next() < 0.04) { // a catch: the morning again, and what was said stays said
        voice.dispose();
        voice = new DevVoice(host(), { caught: true });
        voice.duskExtra = extra;
        step(tpAt(day, '06:00'));
      } else if (rng.next() < 0.04) { // quit and Continue, through the stored memory
        voice.dispose();
        memory = new Heard(readHeard(JSON.parse(JSON.stringify(memory.toJSON()))) ?? undefined);
        voice = new DevVoice(host());
        voice.duskExtra = extra;
        picker = new LivePicker(rng.int(1e6));
      }
    }
  }
  voice.dispose();
  for (const e of dev.log) {
    if (e.kind !== 'said') continue;
    const line = saidTemplate(e);
    expect(line, `${e.subject} is read back`).not.toBeNull();
    said.push({ text: line!.template, id: e.subject!, day: e.day });
  }
  return memory;
}

/** The test's own instructions at the Prompt Mark, the one exception (story/pieceIds isInstruction). */
const exempt = (id: string): boolean => /^piece\.promptMark\.(mark|north|jump|still|speak|leave)\b/.test(id);

describe('one game, one telling', () => {
  test('the Prompt Mark uses every wording of an instruction before it says one again', () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const slot of ['mark', 'north', 'jump', 'still', 'speak', 'leave']) {
        const heard = new Set<string>(), pool = S20.promptMark[slot]!.b;
        for (const _ of pool) heard.add(pieceLine(heard, seed, 'b', 'promptMark', slot)!.text);
        expect(heard.size, `${slot}, seed ${seed}`).toBe(pool.length);
        expect(heard.has(pieceLine(heard, seed, 'b', 'promptMark', slot)!.text)).toBe(true); // still said: they stood on the mark
      }
    }
  });

  test('60 games of three starts: no line is said twice, through catches, Continue and Reinstall', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = rngFor(seed, 'game'), said: { text: string; id: string; day: number }[] = [];
      let heard = new Heard();
      for (let start = 1; start <= 3; start++) {
        heard = play(rng, heard, said, start, 7);
        heard.again();
      }
      const seen = new Map<string, string>();
      for (const s of said) {
        if (exempt(s.id)) continue;
        const key = lineKey(s.text);
        expect(seen.get(key), `seed ${seed}: ${s.id} "${s.text}"`).toBeUndefined();
        seen.set(key, s.id);
      }
      expect(said.length, `seed ${seed}`).toBeGreaterThan(80);
    }
  }, 120_000);

  test('a New Game says the first line again', () => {
    const firstOf = (heard: Heard): string => {
      const said: { text: string; id: string; day: number }[] = [];
      play(rngFor(9, 'game'), heard, said, 1, 1);
      return said[0]!.text;
    };
    const old = new Heard(), first = firstOf(old);
    expect(old.has(first)).toBe(true);
    expect(firstOf(new Heard())).toBe(first);
  });
});
