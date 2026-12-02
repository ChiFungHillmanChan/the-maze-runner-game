import { RUN_DAYS } from '../../src/core/hours';
import { F, heard, type MissionId } from '../../src/story/ids';
import { GRAPH } from '../../src/story/missions';
import { npcDef, type NpcId } from '../../src/people/cast';
import type { Cond, Script } from '../../src/people/talk';

// What a beta run can reach of a person's written talk (lines/<id>.ts): the beta spec's seven days (§2) on the 20-person
// line's engine, with that line's chapters retired (beta stage 01). Pure, and read by tests (tests/people/betaTalks). It
// lives with the tests because it reads the story's mission graph, and src/people may not import the story chunk by name
// (tests/build/chunks).
//
// The act stays 1 for a whole beta run. The story's act (game/story setAct, story/missions actFor) is 2 only on a runner's
// days, 3 once the whisper mission opens and 4 once the council does. A beta run never passes the old runner test, and the
// whole chain hangs off one mission it never completes: `place` (three duty partners), whose only beat, act1.place, stands
// down in a beta run (beta 15a). So `test`, the first run, the rescue, the whisperers, the box and the council never open,
// nobody becomes a runner, and every flag that only those set is never set. The run is days 1 to RUN_DAYS: night 7 ends it.
//
// The reach is a little wider than the game's: a condition holds here unless something above rules it out (trust, phase,
// hands, a meeting, a duty, the stores and the place are all left free, every flag not ruled out may be set, and an opener
// an earlier one always hides is walked too). So a line it calls unreachable is never said, and one it reaches may be.

/** The acts a beta run reaches: the first alone. */
export const BETA_ACTS: readonly number[] = Object.freeze([1]);
/** The days a beta run has, first and last. */
export const BETA_DAYS: readonly [number, number] = Object.freeze([1, RUN_DAYS]) as readonly [number, number];
/** The oldest a flag can be in a beta run, in days: set on the first day, read on the last. */
const MAX_AGE = RUN_DAYS - 1;

/** A need of a mission names a mission when its head (before any `:outcome`) is one: `rescue`, `rescue:hurt`. */
const needsMission = (need: string, ids: ReadonlySet<MissionId>): boolean => ids.has(need.split(':')[0] as MissionId);

/**
 * The missions a beta run never completes: `place`, whose only beat stands down in a beta run, and every mission that
 * needs one of them (a mission completes only once open, and opens only with every need met).
 */
export const BETA_NEVER_MISSIONS: ReadonlySet<MissionId> = (() => {
  const never = new Set<MissionId>(['place']);
  for (let grew = true; grew;) {
    grew = false;
    for (const m of GRAPH.defs) {
      if (never.has(m.id) || !m.needs.some((n) => needsMission(n, never))) continue;
      never.add(m.id);
      grew = true;
    }
  }
  return never;
})();

/** The flags no beta run sets beyond the missions' (`m.<id>`), and why: each is set only past a mission it never reaches. */
export const BETA_NEVER_FLAGS: Readonly<Record<string, string>> = Object.freeze({
  [F.test]: "Mara sets the trial only in her offer, which waits on m.place",
  [F.found]: 'the rescue starts only once the old test is passed, with its mission open',
  [F.helped]: 'the rescue',
  [F.home]: 'the rescue',
  [F.lost]: 'the rescue',
  [F.left]: 'the rescue',
  [F.hurt]: 'the rescue',
  'rescue.alone': 'the rescue',
  [F.tip]: "Kit's tip is Act 3's",
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [heard(n), "overhearing waits on Kit's tip"])),
  [F.told]: "Sol's last step is Act 3's",
  [F.pageDace]: "Dace's page is Act 3's",
  [F.confrontDace]: "confronting Dace needs fragments overheard",
  [F.pageWren]: "Wren's page is Act 3's",
  [F.confrontWren]: "confronting Wren needs fragments overheard",
  [F.council]: "the council is Act 4's",
  [F.tomorrow]: "the council is Act 4's",
});

/** Whether a beta run never sets `flag`. */
export function neverInBeta(flag: string): boolean {
  if (Object.hasOwn(BETA_NEVER_FLAGS, flag)) return true;
  if (flag.startsWith('m.') && BETA_NEVER_MISSIONS.has(flag.slice(2) as MissionId)) return true;
  // A mission's outcome (`m.rescue.hurt`) is set with its mission.
  const dot = flag.indexOf('.', 2);
  return flag.startsWith('m.') && dot > 0 && BETA_NEVER_MISSIONS.has(flag.slice(2, dot) as MissionId);
}

/** Whether `c` can hold somewhere in a beta run (no condition always can). */
export function holdsInBeta(c: Cond | undefined): boolean {
  if (!c) return true;
  if (c.act && !c.act.some((a) => BETA_ACTS.includes(a))) return false;
  const [first, last] = BETA_DAYS;
  const from = Math.max(first, c.days?.[0] ?? first), to = Math.min(last, c.days?.[1] ?? last);
  if (from > to) return false;
  if (c.rescue && !c.rescue.includes('none')) return false; // no rescue: it is always 'none'
  const set = [c.flag, ...(c.allFlags ?? []), c.since?.flag, c.within?.flag].filter((f): f is string => f !== undefined);
  if (set.some(neverInBeta)) return false;
  if (c.notFlag !== undefined && set.includes(c.notFlag)) return false;
  if (c.noFlags?.some((f) => set.includes(f))) return false;
  if (c.since) {
    // Set on day 1 at the soonest: that many days old only from day 1 + days, inside the range.
    if (c.since.days > MAX_AGE || first + c.since.days > to) return false;
    if (c.within?.flag === c.since.flag && c.within.days < c.since.days) return false;
  }
  return true;
}

/** A reply the beta can show: where it is, and what it says. */
export interface BetaReply {
  node: string;
  index: number;
  text: string;
}

/** What a beta run can reach of one script (betaReach). */
export interface BetaReach {
  npc: NpcId;
  /** The openers whose conditions can hold, by place in `openers`. */
  openers: number[];
  /** Every node they open, and every node a reply that can show leads on to, in the order walked. */
  nodes: string[];
  /** The replies those nodes can show. */
  replies: BetaReply[];
  /** The everyday lines that can lead a talk: none unless an opener that can hold leads with one. */
  everyday: string[];
  /** The silent lines, while their condition can hold. */
  silent: string[];
  /** A whisperer's curt lines when a meeting breaks (they meet every day). */
  caught: string[];
}

/** What a beta run can reach of `s`: its openers, nodes, replies and lines (the reach is wider than the game's: see above). */
export function betaReach(s: Script): BetaReach {
  const openers = s.openers.flatMap((o, i) => (holdsInBeta(o.when) ? [i] : []));
  const nodes: string[] = [];
  const replies: BetaReply[] = [];
  const queue = openers.map((i) => s.openers[i].node);
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (nodes.includes(id) || !Object.hasOwn(s.nodes, id)) continue;
    nodes.push(id);
    s.nodes[id].replies.forEach((r, index) => {
      if (!holdsInBeta(r.when)) return;
      replies.push({ node: id, index, text: r.text });
      if (r.next !== 'end') queue.push(r.next);
    });
  }
  const leads = openers.some((i) => s.openers[i].everyday);
  return {
    npc: s.npc,
    openers,
    nodes,
    replies,
    everyday: leads ? s.everyday.filter((l) => holdsInBeta(l.when)).map((l) => l.text) : [],
    silent: s.silent && holdsInBeta(s.silent.when) ? [...s.silent.lines] : [],
    caught: npcDef(s.npc).whisperer ? [...(s.caught ?? [])] : [],
  };
}

/** Every line a beta run can show of `s`, with where it is: the nodes' lines, the replies, everyday, silent and caught. */
export function betaLines(s: Script): { where: string; text: string }[] {
  const r = betaReach(s);
  return [
    ...r.nodes.flatMap((id) => s.nodes[id].lines.map((text) => ({ where: `${s.npc}.${id}`, text }))),
    ...r.replies.map((p) => ({ where: `${s.npc}.${p.node} reply ${p.index}`, text: p.text })),
    ...r.everyday.map((text) => ({ where: `${s.npc} everyday`, text })),
    ...r.silent.map((text) => ({ where: `${s.npc} silent`, text })),
    ...r.caught.map((text) => ({ where: `${s.npc} caught`, text })),
  ];
}
