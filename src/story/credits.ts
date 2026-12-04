import { lang, tr } from '../core/i18n';
import { CAST, npcDef, type NpcId } from '../people/cast';
import { ROSTER_START, onRoster, type RosterSave } from '../people/roster';
import { countKind, interactionsTotal, type DevSave, type LogKind } from './devlog';
import { humanityOf } from './humanity';
import { fill } from './patches';
import { JOBS, S15, V02, type CreditPerson } from './script/s15';

// The special credits (beta spec §14, S15): written from the run's log after every Reinstall ending. The protagonist,
// the ten with what they were to you by this run's interactions (the most: your best friend; 20+: their v0.2
// relation; 1 to 19: what they did with you; none: forgotten), the cut in grey, the deleted as a blank row, who was
// brought back; what you did, with one blank row for something never tried; Humanity and the day the dev found out;
// who made it. The data only: the ending screens are stage 12's. Pure.

/** Mara's trust that restores her v0.1 row, with page 1 read. */
export const V01_TRUST = 70;
/** Interactions from which a person's row is their v0.2 relation. */
export const V02_FROM = 20;

export type CreditRow =
  | { kind: 'person'; id: NpcId; text: string }
  | { kind: 'cut'; id: NpcId; text: string }
  | { kind: 'deleted'; id: NpcId };

export interface CreditsView {
  title: string;
  protagonist: { head: string; name: string };
  roster: { head: string; rows: CreditRow[] };
  rescued: string[];
  did: { head: string; row: string; blank: string | null };
  humanity: string;
  developed: { head: string; names: string[] };
}

export interface CreditsInput {
  dev: DevSave;
  roster: RosterSave;
  /** The test's number (Test #n). */
  test: number;
  /** The name you typed (Write Yourself), or null. */
  name: string | null;
  /** Mara's trust now, and whether page 1 was read: her v0.1 row. */
  maraTrust?: number;
  pageOneRead?: boolean;
  /** Co-Developer was reached: you are on the "Developed by" line too. */
  coDeveloper?: boolean;
}

/** The "You did" row's acts, in order, with the log kinds each counts. */
export const DID: readonly { label: string; kinds: readonly LogKind[] }[] = Object.freeze([
  { label: 'climbed walls', kinds: ['wall'] },
  { label: 'sunsets', kinds: ['sunset'] },
  { label: 'names called right', kinds: ['callright'] },
  { label: 'chains cut', kinds: ['chain1', 'chain2'] },
  { label: 'people rescued', kinds: ['rescue'] },
]);
/** Acts the blank row stands for when any of them was never done: there is more to try. */
const NOTABLE: readonly LogKind[] = ['wall', 'sunset', 'callright', 'chain1', 'chain2', 'rescue', 'shaft', 'truck', 'glass', 'cutdown', 'lead', 'strike', 'room'];

/**
 * The "Developed by" line's names (S15 `cr.dev`, S5.2 `coop.credits`): the dev, and after Co-Developer the player too,
 * by the name they typed or "Protagonist (unnamed)". The ending lanes' Co-Developer scene reads the same two names.
 */
export function developedBy(name: string | null, coDeveloper: boolean): string[] {
  return coDeveloper ? [tr(S15['cr.dev.name']), name ?? tr(S15['cr.unnamed'])] : [tr(S15['cr.dev.name'])];
}

/** The relation a person's row names for `n` interactions, `best` when they had the most. */
function relationOf(id: CreditPerson, n: number, best: boolean): string {
  if (n === 0) return tr(S15['cr.zero']);
  const rel = best ? tr(S15['cr.best']) : n >= V02_FROM ? tr(V02[id]) : tr(JOBS[id]);
  return fill(tr(S15['cr.row']), { person: npcDef(id).name, relation: rel, n });
}

/** The credits of the run as `i` stands. */
export function credits(i: CreditsInput): CreditsView {
  const { dev, roster: r } = i;
  const pass = dev.log.filter((e) => e.p === dev.pass);
  const totals = new Map(ROSTER_START.map((id) => [id, interactionsTotal(dev, id)]));
  let best: NpcId | null = null;
  for (const id of ROSTER_START) if ((totals.get(id) ?? 0) > (best === null ? 0 : totals.get(best)!)) best = id;
  const back = (id: NpcId): boolean => onRoster(r, id) || r.reserves.includes(id);
  const rows = ROSTER_START.map((id): CreditRow => {
    if (r.deleted.includes(id)) return { kind: 'deleted', id };
    const cut = r.cuts.find((c) => c.id === id);
    if (cut && !back(id)) return { kind: 'cut', id, text: fill(tr(S15['cr.cut']), { person: npcDef(id).name, day: cut.day }) };
    const n = totals.get(id) ?? 0;
    if (id === 'mara' && i.pageOneRead && (i.maraTrust ?? 0) >= V01_TRUST) {
      return { kind: 'person', id, text: fill(tr(S15['cr.row']), { person: npcDef(id).name, relation: tr(S15['cr.v01']), n }) };
    }
    return { kind: 'person', id, text: n === 0 ? `${npcDef(id).name}${lang() === 'en' ? ': ' : '：'}${tr(S15['cr.zero'])}` : relationOf(id as CreditPerson, n, id === best) };
  });
  const rescued = pass.filter((e) => e.kind === 'rescue' && e.subject !== undefined).map((e) =>
    fill(tr(S15['cr.rescued']), { husk: CAST.find((c) => c.id === e.subject)?.name ?? e.subject!, day: e.day }));
  const parts = tr(S15['cr.did.row']).split(' · ');
  const did = DID.map((a, k) => parts[k].replace('{n}', String(a.kinds.reduce((s, kind) => s + countKind(pass, kind), 0)))).join(' · ');
  const h = humanityOf(dev);
  return {
    title: fill(tr(S15['cr.title']), { n: i.test }),
    protagonist: { head: tr(S15['cr.protag']), name: i.name ?? tr(S15['cr.unnamed']) },
    roster: { head: tr(S15['cr.roster']), rows },
    rescued,
    did: { head: tr(S15['cr.did']), row: did, blank: NOTABLE.some((k) => countKind(pass, k) === 0) ? tr(S15['cr.blank']) : null },
    humanity: h.knows ? fill(tr(S15['cr.human']), { n: h.n, day: h.knowsDay }) : fill(tr(S15['cr.human.never']), { n: h.n }),
    developed: { head: tr(S15['cr.dev']), names: developedBy(i.name, i.coDeveloper === true) },
  };
}

// ---- kept (beta 15a): the Everyone keepsake's credits, on the room ----

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max = 200): x is string => typeof x === 'string' && x.length <= max;
const strs = (x: unknown, cap: number): x is string[] => Array.isArray(x) && x.length <= cap && x.every((s) => str(s));
const isNpc = (x: unknown): x is NpcId => CAST.some((d) => d.id === x);

function readRow(x: unknown): CreditRow | null {
  if (!isObj(x) || !isNpc(x.id)) return null;
  if (x.kind === 'deleted') return { kind: 'deleted', id: x.id };
  return (x.kind === 'person' || x.kind === 'cut') && str(x.text) ? { kind: x.kind, id: x.id, text: x.text } : null;
}

/** Credits as a store kept them (core/keep's room), or null when anything in them does not read. Lenient by whole. */
export function readCredits(raw: unknown): CreditsView | null {
  if (!isObj(raw)) return null;
  const { title, protagonist: p, roster: r, rescued, did: d, humanity, developed: v } = raw;
  if (!str(title) || !str(humanity) || !strs(rescued, 40)) return null;
  if (!isObj(p) || !str(p.head) || !str(p.name)) return null;
  if (!isObj(r) || !str(r.head) || !Array.isArray(r.rows) || r.rows.length > 20) return null;
  if (!isObj(d) || !str(d.head) || !str(d.row, 600) || !(d.blank === null || str(d.blank))) return null;
  if (!isObj(v) || !str(v.head) || !strs(v.names, 4)) return null;
  const rows = r.rows.map(readRow);
  if (rows.some((x) => x === null)) return null;
  return {
    title, protagonist: { head: p.head, name: p.name }, roster: { head: r.head, rows: rows as CreditRow[] }, rescued: [...rescued],
    did: { head: d.head, row: d.row, blank: d.blank }, humanity, developed: { head: v.head, names: [...v.names] },
  };
}
