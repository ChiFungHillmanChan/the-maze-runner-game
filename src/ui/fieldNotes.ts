import { trIn } from '../core/i18n';
import type { BedState, FieldReport } from '../game/fieldGuide';
import { STRIKE_NEED } from '../story/lastNights';
import { STRIKE_TRUST } from '../story/castLines';
import type { NpcId } from '../people/cast';
import { HUSK_COUNT } from '../people/husks';

const STATUS: Record<BedState, string> = {
  safe: 'Back home', waiting: 'Waiting', following: 'Following', known: 'Name found', missing: 'Unknown', deleted: 'Deleted',
};
const THOUGHT = {
  b: 'Test bot online.',
  o: 'That was not in the test.',
  s: 'Can you read this? Leave a message.',
  k: 'I know you’re not a bot.',
};
const entry = (doc: Document, className: string, text = '') =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A live index of the ten plates. Keep names secret until the player has actually learned them. */
export function fieldNotes(doc: Document, view: FieldReport, touch: boolean): HTMLElement {
  const el = entry(doc, 'field-notes');
  const head = entry(doc, 'field-notes-head');
  head.append(entry(doc, 'field-thought field-stage-' + view.stage, THOUGHT[view.stage]));
  if (view.humanity !== null) head.append(entry(doc, 'field-number', `Humanity · ${view.humanity}`));
  el.append(head);
  if (view.below || view.known || view.safe || view.waiting) {
    const index = entry(doc, 'field-counts');
    const stat = (label: string, n: number, total?: number) => {
      const stat = entry(doc, 'field-stat');
      stat.append(entry(doc, 'field-number', total ? [n, total].join(' / ') : String(n)), entry(doc, 'field-label', label));
      index.append(stat);
    };
    stat('Names', view.known, HUSK_COUNT);
    stat('Back home', view.safe, HUSK_COUNT);
    stat('Waiting', Number(view.waiting));
    stat(trIn('roster', 'Cut'), view.cuts);
    stat('Deleted', view.deleted);
    const rows = entry(doc, 'field-plates');
    for (const bed of view.beds) {
      const row = entry(doc, 'field-plate field-bed-' + bed.state);
      row.append(entry(doc, 'field-id', bed.plate.slice(-2)), entry(doc, 'field-name', bed.name ?? '—'),
        entry(doc, 'field-state', STATUS[bed.state]));
      rows.append(row);
    }
    const lead = view.waiting ? 'Roster full. The duty board has a question.'
      : view.cuts || view.deleted ? 'Someone was removed. Everyone needs a fresh test.'
      : view.choice === 'all' ? 'Keep everyone safe until dawn.'
      : view.day > 6 || view.choice ? 'The rescue deadline has passed.'
      : view.safe === HUSK_COUNT ? 'On night 6, pin “Everyone, together.”'
      : view.beds.some(b => b.state === 'following') ? 'Ride up with them. Only the lift brings them home.'
      : !view.below ? 'Follow the names to the lift in the centre.'
      : touch ? 'By day, crouch at a bed. Hold Call and pick their name.'
      : 'By day, crouch at a bed. Hold Q and pick their name.';
    el.append(index, rows, entry(doc, 'field-next', lead));
  }
  if (view.supporters > 0 || Object.values(view.contacts).some(c => c.eligible)) {
    const line = entry(doc, 'field-strike');
    line.append(entry(doc, 'field-number', [view.supporters, STRIKE_NEED].join(' / ')),
      entry(doc, 'field-label', view.supporters >= STRIKE_NEED ? 'Stand by the fire at 21:00 for 3 seconds.' : 'Ask before dusk. Trust needed · 70'));
    el.append(line);
  }
  return el;
}

export function contactNotes(doc: Document, info: FieldReport['contacts'][NpcId]): HTMLElement {
  const line = entry(doc, 'field-contact');
  for (const [label, done] of [['Talk', info.talked], ['Meal', info.meal], ['Duty', info.helped]] as const) {
    const check = entry(doc, 'field-check');
    check.append(entry(doc, 'field-mark', done ? '✓' : '○'), entry(doc, 'field-label', label));
    line.append(check);
  }
  if (info.invited || info.atRisk || (info.eligible && info.trust >= STRIKE_TRUST))
    line.append(entry(doc, 'field-next', info.invited ? 'Joining tonight' : info.atRisk ? 'Talk before dusk' : 'Ask them to strike'));
  return line;
}
