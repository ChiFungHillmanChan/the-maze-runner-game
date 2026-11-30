import { describe, expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import type { Cond, Script } from '../../src/people/talk';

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
