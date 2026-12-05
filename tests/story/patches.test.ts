import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { SECTORS } from '../../src/core/sectors';
import { CYCLE, appendEntry, day1Dev, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import {
  DEFAULT_HANDLERS, PATCH_RULES, PATCH_TAGS, PatchRegistry, defaultNameOf, defaultPinkZone, inThreeAm, noteHeader, patchLine, patchedTonight,
  recordBuild, runBuild, tagOf, timesFired, type BuildOpts, type RuleId,
} from '../../src/story/patches';
import { S17 } from '../../src/story/script/s17';

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
const SPEC = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-design.md', 'utf8');

const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const night = (d: number, t: number): TimePoint => ({ day: d, phase: 'night', t });
function log(d: DevSave, tp: TimePoint, k: LogKind, subject?: string, place?: string, n = 1): void {
  appendEntry(d, entryAt(d, tp, k, subject, place, n));
}
const SEED = 77;
const opts = (d: number, build: 1 | 2 | 3 = 1, over: Partial<BuildOpts> = {}): BuildOpts => ({ seed: SEED, day: d, build, registry: new PatchRegistry(), ...over });
/** The note's printed lines for build `build` of night `d`, recorded into `dev` as the game does. */
function build(dev: DevSave, d: number, b: 1 | 2 | 3 = 1, over: Partial<BuildOpts> = {}): string[] {
  const { note, changed } = runBuild(dev, opts(d, b, over));
  recordBuild(dev, note, changed);
  return note.lines.map((l) => l.text);
}
const PINK = `KNOWN    Outer wall, ${defaultPinkZone(SEED)}: may pass at 03:00.`;
const KNOWN = S17['patch.known'];

describe('S17 as data', () => {
  /** Every S17 row of the script: its id and the backtick-quoted strings on the row. */
  const rows = new Map(
    [...SCRIPT.slice(SCRIPT.indexOf('## S17')).matchAll(/^\| (patch\.[a-z_0-9.]+) \| (.+) \|$/gm)].map((m) => [m[1], [...m[2].matchAll(/`([^`]+)`/g)].map((q) => q[1])]),
  );

  test('every line is the script\'s, exactly', () => {
    expect(rows.size).toBe(31);
    for (const [id, quoted] of rows) {
      const want = id === 'patch.empty' ? quoted[1] : quoted[0];
      expect(S17[id as keyof typeof S17], id).toBe(want);
    }
    expect(S17['patch.button.again']).toBe(rows.get('patch.button')![1]);
    expect(S17['patch.restored.reserve']).toBe(rows.get('patch.restored')![1]);
    // S19's patch.retrain (P21, the live narrator's give-up) is not the beta script's.
    expect(Object.keys(S17).filter((k) => k !== 'patch.retrain' && !k.startsWith('patch.piece.')).sort()).toEqual([...rows.keys(), 'patch.button.again', 'patch.restored.reserve'].sort());
  });

  test('every tagged line pads its tag to nine columns, the text starting in the tenth', () => {
    for (const [id, text] of Object.entries(S17)) {
      if (id === 'patch.header' || id === 'patch.empty') continue;
      const tag = tagOf(text);
      expect(tag, id).not.toBeNull();
      expect(text.slice(0, 9).trimEnd(), id).toBe(tag);
      expect(text[9], id).not.toBe(' ');
    }
    expect(PATCH_TAGS).toEqual(['FIXED', 'ADDED', 'REMOVED', 'KNOWN', 'NEXT', 'EMPTIED', 'ERROR', 'RESTORED']);
    expect(tagOf('No changes.')).toBeNull();
  });
});

describe('the rules\' table', () => {
  test('is §4.2\'s twenty rows, with their note ids', () => {
    const section = SPEC.slice(SPEC.indexOf('### §4.2'), SPEC.indexOf('## §5'));
    const spec = [...section.matchAll(/^\| (P\d+) \|.*\| ([^|]+) \|$/gm)].map((m) => [m[1], /`([^`]+)`/.exec(m[2])?.[1] ?? null]);
    expect(spec).toHaveLength(20);
    expect(PATCH_RULES.filter((r) => !['P21', 'P22', 'P23', 'P24', 'P25', 'P26'].includes(r.id)).map((r) => [r.id, r.note === 'patch.climb.1' ? 'patch.climb.N' : r.note])).toEqual(spec); // P21: S19's
    for (const r of PATCH_RULES) if (r.note) expect(S17[r.note]).toBeDefined();
  });

  test('P14 alone runs at every build; P5, P19 and P20 have no default handler', () => {
    expect(PATCH_RULES.filter((r) => r.builds === 'every').map((r) => r.id)).toEqual(['P14']);
    expect(Object.keys(DEFAULT_HANDLERS).sort()).toEqual(PATCH_RULES.map((r) => r.id).filter((id) => !['P5', 'P19', 'P20'].includes(id)).sort());
  });
});

describe('each rule\'s line, from its log', () => {
  const cases: [RuleId, LogKind, string | undefined, string | undefined, number, string][] = [
    ['P1', 'climb', 'n.3', 'Ashen Reach', 1, 'FIXED    North wall climbable by people. Raised 2 m.'],
    ['P2', 'texture', 'w.40', 'Sunscar', 1, 'ADDED    Textures, outer ring (Sunscar).'],
    ['P6', 'hithusk', 'juno', 'hit', 1, 'FIXED    Husks too slow. +10%.'],
    ['P7', 'sleep', undefined, 'base', Math.ceil(0.6 * CYCLE), 'ADDED    TODO: Get up.'],
    ['P8', 'door', 'e.1201', undefined, 1, 'REMOVED  Unauthorised door.'],
    ['P9', 'vault', '1', undefined, 1, 'FIXED    Vault open too long.'],
    ['P10', 'breakdoor', 'rook', 'door.hut1', 1, 'FIXED    Doors too easy to break.'],
    ['P11', 'truck', undefined, undefined, 1, 'FIXED    Truck top speed lowered.'],
    ['P12', 'crash', undefined, '4411', 1, 'FIXED    Max 50 items per tile.'],
    ['P13', 'chain1', undefined, undefined, 1, 'FIXED    Lift chain too easy to cut.'],
    ['P14', 'chain2', undefined, undefined, 1, 'REMOVED  Lift button.'],
    ['P15', 'shaft', undefined, undefined, 1, 'ADDED    Lid on the lift shaft.'],
    ['P16', 'glass', undefined, undefined, 1, 'FIXED    Fire case glass replaced.'],
    ['P17', 'rescue', 'juno', 'roster', 1, 'RESTORED Juno (from _cut/).'],
    ['P18', 'delete', 'oren', undefined, 1, 'REMOVED  Oren. (deleted)'],
  ];
  for (const [rule, k, subject, place, n, text] of cases) {
    test(`${rule}: ${text}`, () => {
      const d = newDev();
      log(d, day(2), k, subject, place, n);
      const { note } = runBuild(d, opts(2));
      const line = note.lines.find((l) => l.rule === rule);
      expect(line).toMatchObject({ text, mine: true });
      expect(note.lines.filter((l) => l.rule !== undefined)).toHaveLength(1);
    });
  }

  test('P3: the same shortcut three times', () => {
    const d = newDev();
    for (let i = 0; i < 2; i++) log(d, day(2, 100 + i), 'shortcut', 'sc.4', 'Thornwall');
    log(d, day(2, 200), 'shortcut', 'sc.5', 'Mossdeep');
    expect(build(newDevFrom(d), 2)).toEqual([PINK, KNOWN]);
    log(d, day(2, 300), 'shortcut', 'sc.4', 'Thornwall');
    expect(build(d, 2)).toEqual(['FIXED    Thornwall shortcut too easy. Sealed.', PINK, KNOWN]);
  });

  test('P4: ten interactions with one person, with the count', () => {
    const d = newDev();
    log(d, day(2, 10), 'talk', 'kit', undefined, 9);
    expect(build(newDevFrom(d), 2)).toEqual([PINK, KNOWN]);
    log(d, day(2, 400), 'talk', 'kit', undefined, 3);
    expect(build(d, 2)).toEqual(['ADDED    Kit: 3 more lines. (12 interactions)', PINK, KNOWN]);
  });

  test('P17: a reserve when the roster was full', () => {
    const d = newDev();
    log(d, day(2), 'rescue', 'remy', 'reserve');
    expect(build(d, 2)[0]).toBe('RESTORED Remy (reserve).');
  });

  test('P1: one ladder step a day, five at most; the fifth from a white-model or root wall (§9.3; beta 15a)', () => {
    const d = newDev();
    const steps: string[] = [];
    for (let n = 1; n <= 7; n++) {
      if (n === 5) log(d, day(n), 'wall', 'root');
      else log(d, day(n), 'climb', 'n.3', 'Ashen Reach');
      steps.push(build(d, n)[0]);
    }
    expect(steps.slice(0, 5)).toEqual([1, 2, 3, 4, 5].map((n) => S17[`patch.climb.${n}` as keyof typeof S17]));
    // Climbed (no pink) with nothing more to fix: night 6 has only its NEXT, night 7 no changes.
    expect(steps.slice(5)).toEqual(['NEXT     Night 7: empty _cut/.', 'No changes.']);
    expect(timesFired(d, 'P1')).toBe(5);
  });

  test('P1 step 5: a finished wall climbed or a stack does not count; a white-model wall, a white top or a root wall does', () => {
    const upTo4 = (): DevSave => {
      const d = newDev();
      for (let n = 1; n <= 4; n++) {
        log(d, day(n), 'climb', 'n.3', 'Ashen Reach');
        build(d, n);
      }
      return d;
    };
    const fifth = S17['patch.climb.5'];
    for (const [kind, subject, place] of [['climb', 'n.3', 'Ashen Reach'], ['wall', 'stack', undefined], ['wall', 'kit', undefined]] as const) {
      const d = upTo4();
      log(d, day(5), kind, subject, place);
      expect(build(d, 5), `${kind} ${subject}`).not.toContain(fifth);
    }
    for (const [kind, subject, place] of [['wall', 'white', undefined], ['wall', 'root', undefined], ['texture', 'w.12', 'Ashen Reach']] as const) {
      const d = upTo4();
      log(d, day(5), kind, subject, place);
      expect(build(d, 5), `${kind} ${subject}`).toContain(fifth);
      expect(timesFired(d, 'P1')).toBe(5);
    }
    // Steps 1 to 4 are a finished wall's alone: a white wall early is no step.
    const early = newDev();
    log(early, day(1), 'wall', 'white');
    expect(build(early, 1)).not.toContain(S17['patch.climb.1']);
  });

  test("P12 after Not Responding: the crash wakes you on day 1 of a new pass, whose first build prints the cap, once (beta 15a)", () => {
    const fixed = S17['patch.stack'];
    const d = newDev();
    log(d, day(1, 400), 'crash', undefined, '4411');
    const next = day1Dev(d); // Not Responding: Back to day 1, a new pass with no notes
    expect(build(next, 1)).toContain(fixed);
    expect(build(next, 2)).not.toContain(fixed);
    expect(timesFired(next, 'P12')).toBe(1);
    // The pass after that keeps the cap (climbKept) with no note: the fix is printed once.
    const later = day1Dev(next);
    expect(build(later, 1)).not.toContain(fixed);
  });

  test('P6: +10% three times at most', () => {
    const d = newDev();
    for (let n = 1; n <= 4; n++) {
      log(d, day(n), 'hithusk', 'ivo', 'hit');
      build(d, n);
    }
    expect(timesFired(d, 'P6')).toBe(3);
  });

  test('P14: the button again at every build after', () => {
    const d = newDev();
    log(d, day(3), 'chain2');
    expect(build(d, 3, 1)).toEqual(['REMOVED  Lift button.', PINK, KNOWN]);
    expect(build(d, 3, 2)).toEqual(['REMOVED  Lift button. (again)', KNOWN]);
    expect(build(d, 3, 3)).toEqual(['REMOVED  Lift button. (again)', KNOWN]);
    const next = runBuild(d, opts(4)).note;
    expect(next.lines[0]).toEqual({ id: 'patch.button.again', text: 'REMOVED  Lift button. (again)', mine: false, rule: 'P14' });
  });
});

/** A copy of `d` to build on without touching it. */
function newDevFrom(d: DevSave): DevSave {
  return JSON.parse(JSON.stringify(d)) as DevSave;
}

describe('the note', () => {
  test('rules in table order, then the pink stretch, then KNOWN last', () => {
    const d = newDev();
    log(d, day(2, 10), 'glass');
    log(d, day(2, 20), 'vault', '0');
    log(d, day(2, 30), 'hithusk', 'cass', 'hit');
    const { note } = runBuild(d, opts(2));
    expect(note.lines.map((l) => l.rule ?? l.id)).toEqual(['P6', 'P9', 'P16', 'patch.pink', 'patch.known']);
    expect(note.lines.slice(-2).every((l) => !l.mine)).toBe(true);
    expect(noteHeader(note)).toBe('Patch 0.2.1');
  });

  test('a day with nothing climbed has the pink stretch; any climb, even unfinished, has not', () => {
    const d = newDev();
    expect(build(d, 1)).toEqual([PINK, KNOWN]);
    log(d, day(2), 'wall', 'kit.route');
    expect(build(d, 2)).toEqual(['No changes.']);
    expect(defaultPinkZone(SEED)).toBe(defaultPinkZone(SEED));
    expect(SECTORS.map((s) => s.name)).toContain(defaultPinkZone(SEED));
    expect(build(newDev(), 1, 1, { pinkZone: 'Duskmere' })[0]).toBe('KNOWN    Outer wall, Duskmere: may pass at 03:00.');
  });

  test('night 6\'s first build ends with NEXT, after KNOWN', () => {
    const d = newDev();
    expect(build(d, 6)).toEqual([PINK, KNOWN, 'NEXT     Night 7: empty _cut/.']);
    expect(build(d, 6, 2)).toEqual(['No changes.']);
    expect(build(newDev(), 5, 2, { next: true })).toEqual(['NEXT     Night 7: empty _cut/.']);
  });

  test('builds 2 and 3 run only the every-build rules, over this night', () => {
    const d = newDev();
    log(d, night(2, 5), 'glass'); // after 21:00: tomorrow's
    expect(build(d, 2, 2)).toEqual(['No changes.']);
    expect(build(d, 3, 1)).toEqual(['FIXED    Fire case glass replaced.', PINK, KNOWN]);
  });

  test('the window: since the last 21:00, so a night\'s hit is patched the next evening', () => {
    const d = newDev();
    log(d, night(2, 30), 'hithusk', 'fen', 'hit');
    expect(build(d, 2)).toEqual([PINK, KNOWN]);
    expect(build(d, 3)[0]).toBe('FIXED    Husks too slow. +10%.');
    expect(build(d, 4)[0]).toBe(PINK);
  });

  test('another pass\'s entries are not this pass\'s day', () => {
    const d = newDev();
    log(d, day(2), 'glass');
    d.pass = 1;
    expect(build(d, 2)).toEqual([PINK, KNOWN]);
  });

  test('the same memory gives the same note', () => {
    const d = newDev();
    log(d, day(4, 1), 'talk', 'tove', undefined, 11);
    log(d, day(4, 2), 'texture', 'w.9', 'Duskmere');
    log(d, day(4, 3), 'rescue', 'juno', 'roster');
    const a = runBuild(d, opts(4)), b = runBuild(newDevFrom(d), opts(4));
    expect(a).toEqual(b);
    expect(a.note.lines.map((l) => l.text)).toEqual([
      'ADDED    Textures, outer ring (Duskmere).', 'ADDED    Tove: 3 more lines. (11 interactions)', 'RESTORED Juno (from _cut/).', KNOWN,
    ]);
  });
});

describe('recording and the tonight set', () => {
  test('a rebuilt build replaces its note; notes stay in time order', () => {
    const d = newDev();
    log(d, day(2), 'glass');
    build(d, 3);
    build(d, 2);
    build(d, 2);
    expect(d.notes.map((n) => [n.day, n.build])).toEqual([[2, 1], [3, 1]]);
    expect(timesFired(d, 'P16')).toBe(1);
  });

  test('build 1 starts the night\'s set, builds 2 and 3 add to it, the next night starts again', () => {
    const d = newDev();
    log(d, day(2, 1), 'chain1');
    log(d, day(2, 2), 'climb', 'n.3', 'Ashen Reach');
    log(d, day(2, 3), 'chain2');
    build(d, 2);
    expect(patchedTonight(d, 2)).toEqual(['ladder.1', 'wall:n.3', 'chain', 'button']);
    build(d, 2, 2);
    expect(patchedTonight(d, 2)).toEqual(['ladder.1', 'wall:n.3', 'chain', 'button']);
    expect(patchedTonight(d, 3)).toEqual([]);
    build(d, 3);
    expect(patchedTonight(d, 3)).toEqual(['button', 'pink']);
  });

  test('the 03:00 window is night from the third build to the dawn', () => {
    expect(inThreeAm(night(2, CONFIG.WAVE_TIMES[2]))).toBe(true);
    expect(inThreeAm(night(2, CONFIG.WAVE_TIMES[2] - 0.1))).toBe(false);
    expect(inThreeAm({ day: 2, phase: 'dawn', t: 0 })).toBe(false);
    expect(inThreeAm(day(2, 590))).toBe(false);
  });
});

describe('the registry', () => {
  test('a later stage\'s handler takes a rule\'s place, with what it is handed; null takes it away', () => {
    const reg = new PatchRegistry();
    const d = newDev();
    log(d, day(3), 'talk', 'rook');
    reg.set('P5', (ctx) => [patchLine('patch.cut', { person: ctx.nameOf(String(ctx.extra.cut)) }, { rule: 'P5', changed: [`dropped:${ctx.extra.cut}`] })]);
    reg.set('P9', null);
    log(d, day(3), 'vault', '0');
    const { note, changed } = runBuild(d, opts(3, 1, { registry: reg, extra: { cut: 'sol' } }));
    expect(note.lines.map((l) => l.text)).toEqual(['REMOVED  Sol. (0 interactions, 2 days)', PINK, KNOWN]);
    expect(changed).toEqual(['dropped:sol', 'pink']);
  });

  test('an empty registry prints only what the build itself adds', () => {
    const d = newDev();
    log(d, day(2), 'glass');
    expect(runBuild(d, opts(2, 1, { registry: new PatchRegistry(false) })).note.lines.map((l) => l.id)).toEqual(['patch.pink', 'patch.known']);
  });

  test('names: the cast\'s, else the subject with a capital', () => {
    expect(defaultNameOf('tamsin')).toBe('Tamsin');
    expect(defaultNameOf('remy')).toBe('Remy');
  });
});
