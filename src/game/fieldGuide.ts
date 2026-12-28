import { cellCenter, edgeCells } from '../core/grid';
import type { World } from '../core/world';
import type { TimePoint } from '../core/clock';
import { CAST, type NpcId } from '../people/cast';
import { deletedFlag, HUSK_OWNERS, nameIdOf, plateOf, rescuedFlag, type HuskOwner } from '../people/husks';
import { onRoster, rosterOf } from '../people/roster';
import { hasFlag, type PeopleState } from '../people/state';
import { strikeOffered } from '../story/castLines';
import { cutTonight, stayedBoth } from '../story/cast';
import { interactionsByPerson, type DevSave } from '../story/devlog';
import { humanityOf } from '../story/humanity';
import { huskName, learnedFlag } from '../story/huskNames';
import { strikers } from '../story/lastNights';
import { pickedChoice } from '../story/nightSix';

export type BedState = 'safe' | 'waiting' | 'following' | 'known' | 'missing' | 'deleted';
export type FieldReport = ReturnType<typeof fieldReport>;

/** A name persists between tests. A rescue is about the current roster, including its reserves. */
export function fieldReport(people: PeopleState, dev: DevSave, tp: TimePoint, followers: readonly HuskOwner[], replay: boolean, learned: readonly string[] = []) {
  const roster = rosterOf(people), { day } = tp;
  const beds = HUSK_OWNERS.map((owner, index) => {
    const id = owner === 'you' ? 'remy' : owner;
    const removed = hasFlag(people, deletedFlag(owner)) || (owner !== 'you' && roster.deleted.includes(owner));
    const known = !removed && (hasFlag(people, learnedFlag(owner)) || learned.includes(nameIdOf(owner)));
    const safe = owner === 'you' ? hasFlag(people, rescuedFlag(owner)) : onRoster(roster, id) || roster.reserves.includes(id);
    const state: BedState = removed ? 'deleted' : roster.waiting === id ? 'waiting' : safe ? 'safe'
      : followers.includes(owner) ? 'following' : known ? 'known' : 'missing';
    return { plate: plateOf(index), name: known ? huskName(owner) : null, state };
  });
  const invited = strikers(people.story.flags, roster, day);
  const atRisk = cutTonight(dev, roster, day, (id) => stayedBoth(people, id, day));
  const got = people.today.day === day ? people.today.got : [];
  const talks = interactionsByPerson(dev, day);
  const contact = (id: NpcId) => ({
    trust: people.trust[id], talked: !!talks[id] || got.includes('talk.' + id),
    meal: got.includes('meal.' + id), helped: got.includes('duty.' + id), invited: invited.includes(id),
    eligible: onRoster(roster, id) && strikeOffered(id, people.trust[id], tp.phase, people.story.flags, day),
    atRisk: tp.phase === 'day' && id === atRisk,
  });
  const contacts = Object.fromEntries(CAST.map(({ id }) => [id, contact(id)])) as Record<NpcId, ReturnType<typeof contact>>;
  const h = humanityOf(dev);
  return {
    beds, known: beds.filter(b => b.name !== null).length, safe: beds.filter(b => b.state === 'safe').length,
    waiting: roster.waiting !== null, cuts: roster.cuts.length, deleted: roster.deleted.length,
    day, contacts, supporters: invited.length, stage: h.stage, humanity: replay ? h.n : null, choice: pickedChoice(people.story.flags),
    below: dev.log.some(e => e.kind === 'cutdown'),
  };
}

interface LessonState {
  day: number; replay: boolean; urgent: boolean; inside: boolean;
  talked: boolean; listed: boolean; board: boolean; journal: boolean; lift: boolean; gate: boolean;
}

/** Rook first, then the day's own list (no lesson: the card has it), and with that done the rest of the base. */
export function nextLesson(s: LessonState) {
  if (s.day !== 1 || s.replay || s.urgent) return null;
  if (s.inside && !s.talked && !s.board) return 'leave';
  if (!s.talked) return 'rook';
  if (!s.listed) return null;
  if (!s.board) return 'board';
  if (!s.journal) return 'journal';
  if (!s.lift) return 'lift';
  if (!s.gate) return 'gate';
  return null;
}

/** Same distance criterion as TodoWatch, but route to the accessible side, not the locked room. */
export function vaultApproach(w: Pick<World, 'vaults'>) {
  const distance = (c: number) => { const p = cellCenter(c); return Math.hypot(p.x, p.z); };
  const v = w.vaults.reduce((a, b) => distance(a.cell) >= distance(b.cell) ? a : b);
  return cellCenter(edgeCells(v.door).find(c => c !== v.cell)!);
}
