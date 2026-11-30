import { describe, expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import { holds, openTalk, type Cond, type Script, type TalkCtx } from '../../src/people/talk';
import { F, mission } from '../../src/story/ids';

// Ivo never dies (spec 7.1, Review Focus 5): when the rescue goes wrong he comes home hurt. Every line said because the
// rescue ended lost or left, or because Ivo is hurt, is true of a hurt Ivo, and nothing reads the old death flag.

/** The flags that mean the rescue went wrong, and the old death flag that no longer can be set. */
const WRONG = ['dead.ivo', 'rescue.lost', 'rescue.left', 'ivo.hurt'];
/** What a line about a hurt Ivo never says. A dead end is a corridor, not a death. */
const DEATH = /\b(dead(?! ends?\b)|died|dies|death|buried|grave|killed|mourn\w*)\b|\b(lost|lose) (him|ivo)\b|\b(he's|he is|ivo's|ivo is) gone\b|never came (back|home)/i;

/** Every flag a condition names, whatever field names it. */
const flagsOf = (c: Cond): string[] => [
  c.flag, c.notFlag, c.since?.flag, c.within?.flag, ...(c.allFlags ?? []), ...(c.noFlags ?? []),
].filter((f): f is string => f !== undefined);

/** Whether a condition holds only once the rescue went wrong: the lost or left rescue, or one of WRONG as a flag it needs. */
const wrong = (c: Cond | undefined): boolean => {
  if (!c) return false;
  if (c.rescue?.some((o) => o === 'lost' || o === 'left')) return true;
  const needs = [c.flag, c.since?.flag, c.within?.flag, ...(c.allFlags ?? [])];
  return needs.some((f) => f !== undefined && WRONG.includes(f));
};

/** Every text a script says because the rescue went wrong: what its own condition gates, and all a talk reaches from it. */
function saidWhenWrong(s: Script): string[] {
  const out: string[] = [];
  const reached = new Set<string>();
  const queue: string[] = s.openers.filter((o) => wrong(o.when)).map((o) => o.node);
  for (const n of Object.values(s.nodes)) {
    for (const r of n.replies) {
      if (!wrong(r.when)) continue;
      out.push(r.text);
      if (r.next !== 'end') queue.push(r.next);
    }
  }
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (reached.has(id) || !s.nodes[id]) continue;
    reached.add(id);
    out.push(...s.nodes[id].lines);
    for (const r of s.nodes[id].replies) {
      out.push(r.text);
      if (r.next !== 'end') queue.push(r.next);
    }
  }
  for (const l of s.everyday) if (wrong(l.when)) out.push(l.text);
  if (s.silent && wrong(s.silent.when)) out.push(...s.silent.lines);
  return out;
}

/** Every condition in a script: its openers', replies', everyday lines' and silent line's. */
const conditions = (s: Script): Cond[] => [
  ...s.openers.map((o) => o.when),
  ...Object.values(s.nodes).flatMap((n) => n.replies.flatMap((r) => (r.when ? [r.when] : []))),
  ...s.everyday.flatMap((l) => (l.when ? [l.when] : [])),
  ...(s.silent ? [s.silent.when] : []),
];

const scripts = (): [NpcId, Script][] => Object.entries(SCRIPTS) as [NpcId, Script][];

describe('Ivo hurt, never dead (spec 7.1)', () => {
  test('nothing said after a lost or left rescue, or of a hurt Ivo, says he died or is gone', () => {
    let seen = 0;
    for (const [id, s] of scripts()) {
      for (const text of saidWhenWrong(s)) {
        seen++;
        expect(text, `${id}: ${text}`).not.toMatch(DEATH);
      }
    }
    // The sweep is real: it reaches the rescue's own talks, everyday lines and the nodes after them.
    expect(seen).toBeGreaterThan(40);
    const rook = saidWhenWrong(SCRIPTS.rook!);
    for (const node of ['ivoLost', 'ivoLeft', 'sorry', 'more']) for (const l of SCRIPTS.rook!.nodes[node].lines) expect(rook, node).toContain(l);
    expect(saidWhenWrong(SCRIPTS.cass!)).toEqual(expect.arrayContaining(SCRIPTS.cass!.nodes.leftHurt.lines));
    expect(saidWhenWrong(SCRIPTS.ivo!)).toEqual(expect.arrayContaining(SCRIPTS.ivo!.nodes.laidUp.lines));
    // The pattern catches what it is for.
    for (const bad of ["We lost Ivo.", "Ivo's gone.", 'He died out there.', 'He never came home.', 'Nobody mourns him.', 'Ivo is dead.']) expect(bad).toMatch(DEATH);
    expect('Every dead end on the chart.').not.toMatch(DEATH);
  });

  test('no condition anywhere reads dead.ivo', () => {
    for (const [id, s] of scripts()) {
      for (const c of conditions(s)) expect(flagsOf(c), `${id}: ${JSON.stringify(c)}`).not.toContain('dead.ivo');
    }
  });

  test('a hurt Ivo is somewhere: at Juno\'s, or his map tube is out where he fell', () => {
    const said = scripts().flatMap(([, s]) => saidWhenWrong(s)).join('\n');
    expect(said).toMatch(/Juno/);
    expect(said).toMatch(/map tube/);
  });
});

// Ivo lies at Juno's for one day (UI-7): story/beats/maptube stages him at the healer's on the day after his night out,
// and from the next day he is on his feet and out through his gate. So a line that has him in bed is said on that day only.
/** The day of his night out: left that day, or lost in its night. Play sets `ivo.hurt` and the rescue's mission to it. */
const D = 16;
/** The one day he lies at the healer's. His map tube can be fetched from this morning on. */
const BED_DAY = D + 1;
/** The flags as play leaves them (beats/rescue leave and dawnLost), with `id` long met and the newcomer long named. */
const playFlags = (id: NpcId, way: 'left' | 'lost'): Record<string, number> => ({
  [`met.${id}`]: 1, [`came.${id}`]: 1, name: 2, [mission('firstrun')]: 10, [F.found]: D, [F.hurt]: D, [mission('rescue')]: D,
  ...(way === 'left' ? { [F.left]: D } : { [F.help]: D, [F.helped]: D, [F.lost]: D }),
});
/** A talk with `id` on `day`. Ivo himself is at the healer's on the bed day, as the story stages him, and nowhere near it after. */
const ctx = (id: NpcId, way: 'left' | 'lost', day: number, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc: id, trust: 55, day, act: 2, phase: 'day', flags: playFlags(id, way), carrying: null, meeting: false, dutyToday: false,
  name: 'Sam', rescue: way, stores: newPeople().stores, at: id === 'ivo' && day === BED_DAY ? 'healer' : undefined, ...o,
});
const PHASES = ['day', 'dusk', 'night', 'dawn'] as const;

describe("Ivo lies at Juno's for one day, in the world and in what people say (UI-7)", () => {
  /** Words that have him in bed, at Juno's, or not yet up. */
  const ABED = /at Juno's|over to Juno's|Juno's (?:door|back room)|my back room|Juno has him|laid up|l(?:ie|ying) still|till he's (?:up|on his feet)|sit with him/i;

  test('nobody says he is in bed on a day he is on his feet, or on the evening he is still out there', () => {
    let abed = 0;
    for (const [id, s] of scripts()) {
      for (const way of ['left', 'lost'] as const) {
        for (let day = D; day <= D + 30; day++) {
          // A loss is told at the dawn that ends D: no talk of that day's comes before it.
          for (const phase of way === 'lost' && day === D ? (['dawn'] as const) : PHASES) {
            for (const act of [2, 3]) {
              for (const trust of [10, 30, 55, 80]) {
                const t = openTalk(s, ctx(id, way, day, { phase, act, trust }));
                if (t?.kind !== 'talk') continue;
                const said = t.view.lines.join(' ');
                if (!ABED.test(said)) continue;
                abed++;
                expect(day, `${id}, ${way}, day ${day}, ${phase}, act ${act}, trust ${trust}: ${said}`).toBe(BED_DAY);
              }
            }
          }
        }
      }
    }
    // The sweep is real: on the bed day itself, people do say it.
    expect(abed).toBeGreaterThan(20);
  });

  test("Ivo's own bed talk is said where he lies, at the healer's, and nowhere else", () => {
    for (const way of ['left', 'lost'] as const) {
      const view = (day: number, o: Partial<TalkCtx> = {}) => {
        const t = openTalk(SCRIPTS.ivo!, ctx('ivo', way, day, o));
        return t?.kind === 'talk' ? t.view.node : null;
      };
      expect(view(BED_DAY), way).toBe('laidUp');
      // Staged there on a later day too (a loss told a day late), he says it still: the place is what makes it true.
      expect(view(BED_DAY + 1, { at: 'healer' }), way).toBe('laidUp');
      for (const day of [D, BED_DAY + 1, BED_DAY + 2, D + 10]) expect(view(day), `${way}, day ${day}`).not.toBe('laidUp');
      expect(view(BED_DAY, { at: 'campfire' }), way).not.toBe('laidUp');
    }
  });

  test('each everyday line that has him in bed holds on the bed day and on no other', () => {
    const LINES: [NpcId, RegExp, ('left' | 'lost')[]][] = [
      ['mara', /Ivo's at Juno's with a leg like a broken gate/, ['lost']],
      ['wren', /till he's on his feet/, ['left', 'lost']],
      ['fen', /laid up at Juno's now/, ['lost']],
      ['fen', /Ivo's at Juno's, and the pen's been quiet/, ['left']],
      ['kit', /down at Juno's door at dusk/, ['lost']],
      ['tove', /Ivo's at Juno's, they say/, ['lost']],
      ['tove', /bowl over to Juno's first/, ['left']],
      ['juno', /I sit with him/, ['left', 'lost']],
    ];
    for (const [id, text, ways] of LINES) {
      const line = SCRIPTS[id]!.everyday.find((l) => text.test(l.text));
      expect(line, `${id}: ${text}`).toBeDefined();
      for (const way of ways) {
        expect(holds(line!.when, ctx(id, way, BED_DAY)), `${id}, ${way}, the bed day`).toBe(true);
        // And it is that day's line: the first of the list that holds, ahead of the lines for the days after.
        expect(SCRIPTS[id]!.everyday.find((l) => holds(l.when, ctx(id, way, BED_DAY)))?.text, `${id}, ${way}`).toBe(line!.text);
        for (const day of [D, BED_DAY + 1, BED_DAY + 4, D + 20]) expect(holds(line!.when, ctx(id, way, day)), `${id}, ${way}, day ${day}`).toBe(false);
      }
    }
  });

  test("Mara's and Wren's other words on his leg are for the days just after, as Juno's and Kit's are, not all of Act 2", () => {
    const LINES: [NpcId, RegExp, 'left' | 'lost'][] = [
      ['mara', /the maze did it, not you/, 'lost'],
      ['mara', /Ivo pays for it tonight/, 'left'],
      ['mara', /Nobody's blaming you for Ivo's leg/, 'left'],
      ['wren', /I'm sorry about Ivo's leg/, 'left'],
    ];
    for (const [id, text, way] of LINES) {
      const line = SCRIPTS[id]!.everyday.find((l) => text.test(l.text))!;
      for (const day of [BED_DAY, D + 5]) expect(holds(line.when, ctx(id, way, day)), `${id}, day ${day}`).toBe(true);
      for (const day of [D + 6, D + 20]) expect(holds(line.when, ctx(id, way, day)), `${id}, day ${day}`).toBe(false);
    }
  });

  test('a talk that only passed his bed on the way says what stays true on each of its days', () => {
    // Cass's two talks are said for two days, and Rook's once whenever he is first talked to: none says where Ivo is now.
    const said = (id: NpcId, node: string) => SCRIPTS[id]!.nodes[node].lines.join(' ');
    for (const [id, node] of [['cass', 'lost'], ['cass', 'leftHurt'], ['rook', 'ivoLost']] as const) expect(said(id, node), `${id}.${node}`).not.toMatch(ABED);
    expect(said('cass', 'leftHurt')).toMatch(/We found him there at dawn/);
    expect(said('rook', 'ivoLost')).toMatch(/found Ivo at his gate at dawn/);
  });
});

// Brought home, Ivo is up from the first day (Rook's own word: "Up, complaining"), and Rook's talk of it is said once,
// whenever he is first talked to in Act 2. So it does not say where Juno has him sitting now.
test("Rook's word on an Ivo brought home says what Juno wants, not where she has him", () => {
  const well = SCRIPTS.rook!.nodes.ivoWell.lines.join(' ');
  expect(well).toBe('Bruised, hungry, and not to be told to rest. So: himself. Juno wants him by the fire where she can watch him.');
  expect(well).not.toMatch(/Juno has him/);
  // It is still what "Is he all right?" leads to, from the talk of his coming home.
  expect(SCRIPTS.rook!.nodes.ivoBack.replies.map((r) => r.next)).toContain('ivoWell');
});

// Ivo's map tube lies where he spent the night until the player fetches it and hands it to Pell (beats/maptube: the
// mission `maptube`, from the morning after). Nobody says it is still out there once she has it (UI-8).
describe("Ivo's map tube is out in the maze only until it is in Pell's hands (UI-8)", () => {
  /** Words that have the tube still lying out there. */
  const OUT = /map tube is out in the maze|out where he fell/i;
  /** The tube handed to Pell on `day`: its mission done. */
  const handed = (id: NpcId, way: 'left' | 'lost', day: number): Record<string, number> => ({ ...playFlags(id, way), [mission('maptube')]: day });
  const said = (id: NpcId, c: TalkCtx): string => {
    const t = openTalk(SCRIPTS[id]!, c);
    return t?.kind === 'talk' ? t.view.lines.join(' ') : '';
  };

  test('while it lies out there, Pell, Juno and Cass say so', () => {
    for (const way of ['left', 'lost'] as const) {
      expect(said('pell', ctx('pell', way, BED_DAY)), `pell, ${way}`).toMatch(/his map tube is out in the maze/);
      expect(SCRIPTS.juno!.everyday.some((l) => OUT.test(l.text) && holds(l.when, ctx('juno', way, BED_DAY + 1))), `juno, ${way}`).toBe(true);
    }
    expect(said('cass', ctx('cass', 'lost', BED_DAY))).toMatch(/He left his map tube out where he fell/);
  });

  test('once Pell has it, nobody says it is still out, on that day or any after', () => {
    let talks = 0;
    for (const [id, s] of scripts()) {
      for (const way of ['left', 'lost'] as const) {
        for (let day = BED_DAY; day <= D + 30; day++) {
          for (const phase of PHASES) {
            for (const act of [2, 3]) {
              for (const trust of [10, 30, 55, 80]) {
                const c = ctx(id, way, day, { phase, act, trust, flags: handed(id, way, BED_DAY) });
                const lines = said(id, c);
                if (lines !== '') talks++;
                expect(lines, `${id}, ${way}, day ${day}, ${phase}, act ${act}, trust ${trust}`).not.toMatch(OUT);
                // An everyday line the day did not pick is no truer for it.
                for (const l of s.everyday) if (OUT.test(l.text)) expect(holds(l.when, c), `${id}: ${l.text}`).toBe(false);
              }
            }
          }
        }
      }
    }
    expect(talks).toBeGreaterThan(1000);
  });

  test("Pell goes back to her plain word on the board, and Cass's talk of the loss goes on without the tube", () => {
    for (const way of ['left', 'lost'] as const) {
      const board = said('pell', ctx('pell', way, BED_DAY, { flags: handed('pell', way, BED_DAY) }));
      expect(board, way).toMatch(/The board is current/);
      expect(board, way).not.toMatch(/map tube/);
    }
    const flags = { ...handed('cass', 'lost', BED_DAY), [F.leave]: D };
    const t = openTalk(SCRIPTS.cass!, ctx('cass', 'lost', BED_DAY, { flags }));
    expect(t?.kind).toBe('talk');
    if (t?.kind !== 'talk') return;
    expect(t.view.lines.join(' ')).toMatch(/Somebody found him\..*One day I'll want to hear all he said to you out there/);
    expect(t.view.lines.join(' ')).not.toMatch(/map tube/);
    // Ivo's word for her can still be passed on, as it can while the tube lies out.
    const withTube = openTalk(SCRIPTS.cass!, ctx('cass', 'lost', BED_DAY, { flags: { ...playFlags('cass', 'lost'), [F.leave]: D } }));
    expect(withTube?.kind === 'talk' && withTube.view.replies.map((r) => r.text)).toEqual(t.view.replies.map((r) => r.text));
    expect(t.view.replies.map((r) => r.text)).toContain('Ivo asked me to tell you something.');
  });
});
