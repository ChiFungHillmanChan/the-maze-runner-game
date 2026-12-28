// S15 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): the special credits' words, exactly
// as the script has them. Change a line there first. story/credits fills `{n}`, `{name}`, `{person}`, `{relation}`,
// `{husk}` and `{day}`. Pure data.

import type { NpcId } from '../../people/cast';

/** The ten of the starting roster, in the script's order: the credits name a relation for each. */
export type CreditPerson = 'rook' | 'mara' | 'pell' | 'kit' | 'hollis' | 'lio' | 'tamsin' | 'sol' | 'dace' | 'tove';

export const S15 = Object.freeze({
  'cr.title': 'Test #{n}',
  'cr.protag': 'Protagonist',
  'cr.unnamed': 'Protagonist (unnamed)',
  'cr.roster': 'Roster',
  'cr.row': '{person}: {relation} ({n})',
  'cr.best': 'your best friend',
  'cr.zero': 'forgotten (0)',
  'cr.v01': 'your sister (v0.1 restored)',
  'cr.cut': '{person}: cut on day {day}',
  'cr.rescued': '{husk}: brought back on day {day}',
  'cr.did': 'You did',
  'cr.did.row': 'climbed walls {n} · sunsets {n} · names called right {n} · chains cut {n} · people rescued {n}',
  'cr.blank': '________: 0',
  'cr.human': 'Humanity {n} · found you human on day {day}',
  'cr.human.never': 'Humanity {n} · never found out',
  'cr.dev': 'Developed by',
  'cr.dev.name': 'the dev',
} as const);

/** S15 cr.v02: the relation of someone with 20+ interactions (their v0.2 draft). */
export const V02: Readonly<Record<CreditPerson, string>> = Object.freeze({
  rook: 'your headmaster', mara: 'your ex', pell: 'your old colleague', kit: 'your little sister', hollis: 'the one who fixed things',
  lio: 'your driving teacher', tamsin: 'your old boss', sol: "your old boss's husband", dace: 'the one who listened', tove: 'the one who copied you',
});

/** S15 cr.job: what someone with 1–19 interactions did with you. */
export const JOBS: Readonly<Record<CreditPerson, string>> = Object.freeze({
  rook: 'read you the board', mara: 'patched you up', pell: 'drew maps with you', kit: 'showed you the wall', hollis: 'fixed things for you',
  lio: 'looked after the truck', tamsin: 'made your lunch', sol: 'grew your food', dace: 'heard the builds with you', tove: 'followed you around',
});

/** Whether `id` is one of the ten the credits name a relation for. */
export const isCreditPerson = (id: NpcId | string): id is CreditPerson => Object.hasOwn(V02, id);
