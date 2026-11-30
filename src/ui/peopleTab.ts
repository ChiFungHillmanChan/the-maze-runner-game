import { CAST, type NpcId } from '../people/cast';
import { arrived } from '../people/lives';
import { SPECIALS, TRUST_WORDS, hasFlag, trustLevel, type PeopleState } from '../people/state';
import { remembers } from '../story/ids';
import { memoryDef } from '../story/memories';

// The journal's People tab (spec §12): everyone the newcomer has met, with their duty, how far they trust the
// newcomer, the special that trust has unlocked, and what they remember once their memory is back (stage 5). The rows
// are worked out here, apart from the DOM, so a test can read them.

/** One row of the People tab. */
export interface PeopleRow {
  id: NpcId;
  name: string;
  /** Their duty, as the cast words it. */
  duty: string;
  /** Their trust's level as a word (TRUST_WORDS). */
  trust: string;
  /** Trust in fifths, 0..5: the bar's filled segments. */
  bar: number;
  /** The label of their special once reached (special.<id>), else null. */
  special: string | null;
  /** What they remember once their memory is back (story/ids remembers): their memory's gain, else null. */
  remembered: string | null;
}

/** Segments in a row's trust bar. */
export const BAR_SEGMENTS = 5;

/**
 * The tab's rows on `day` (the clock's tp.day), in CAST order: only people flagged `met.<id>` who are in the base by
 * then (a newcomer from the day they were found at a gate: people/lives arrived).
 */
export function peopleRows(s: PeopleState, day: number): PeopleRow[] {
  return CAST.filter((d) => hasFlag(s, `met.${d.id}`) && arrived(s, d.id, day)).map((d) => {
    const trust = s.trust[d.id];
    const sp = SPECIALS[d.id];
    return {
      id: d.id,
      name: d.name,
      duty: d.dutyLabel,
      trust: TRUST_WORDS[trustLevel(trust)],
      bar: Math.round(trust / 20),
      special: sp && hasFlag(s, `special.${d.id}`) ? sp.label : null,
      remembered: remembers(s.story.flags, d.id) ? memoryDef(d.id).gain : null,
    };
  });
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** The letter on a card's disc: the name's first letter, upper case ('' for a name with none). */
export const personInitial = (name: string): string => name.match(/\p{L}/u)?.[0].toUpperCase() ?? '';

/** The tab's contents: a card per row, led by the person's initial on a disc, or a line saying nobody is met yet. */
export function peopleCards(doc: Document, rows: readonly PeopleRow[]): HTMLElement[] {
  if (rows.length === 0) return [div(doc, 'journal-empty', 'Nobody yet. Walk up to someone and talk to them.')];
  return rows.map((r) => {
    const card = div(doc, 'journal-person');
    const disc = card.appendChild(div(doc, 'journal-person-initial', personInitial(r.name)));
    disc.setAttribute('aria-hidden', 'true'); // the name beside it says it
    const head = card.appendChild(div(doc, 'journal-person-head'));
    head.append(div(doc, 'journal-person-name', r.name), div(doc, 'journal-person-duty', r.duty));
    const trust = card.appendChild(div(doc, 'journal-person-trust'));
    const bar = trust.appendChild(div(doc, 'journal-person-bar'));
    bar.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < BAR_SEGMENTS; i++) bar.append(div(doc, i < r.bar ? 'journal-person-seg on' : 'journal-person-seg'));
    trust.append(div(doc, 'journal-person-word', r.trust));
    if (r.special) card.append(div(doc, 'journal-person-special', r.special));
    if (r.remembered) card.append(div(doc, 'journal-person-special journal-person-memory', r.remembered));
    return card;
  });
}
