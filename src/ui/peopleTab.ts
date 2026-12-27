import { trIn } from '../core/i18n';
import { tr } from '../core/i18n';
import { CAST, type NpcId } from '../people/cast';
import { HUSK_HOLDS, type HuskOwner } from '../people/husks';
import { arrived } from '../people/lives';
import { SPECIALS, TRUST_WORDS, hasFlag, trustLevel, type PeopleState } from '../people/state';
import { remembers } from '../story/ids';
import { memoryDef } from '../story/memories';
import type { FieldReport } from '../game/fieldGuide';
import { contactNotes } from './fieldNotes';
import { knownByName } from './nameTags';
import { scrub } from './scrub';

// The journal's People tab (spec §12): everyone the newcomer has met, with their duty, how far they trust the
// newcomer, the special that trust has unlocked, and what they remember once their memory is back (stage 5). The rows
// are worked out here, apart from the DOM, so a test can read them.
// A card also shows what its person's Husk held (spec 6.2, people/husks HUSK_HOLDS) once that Husk has been shot at the
// exit in any game: the endings book keeps whose were (`freed`), so a New Game does not forget it. Your own has a card
// of its own, last.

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
 * The tab's rows on `day` (the clock's tp.day), in CAST order: only people you know by name (ui/nameTags) who are in the base by
 * then (a newcomer from the day they were found at a gate: people/lives arrived).
 */
export function peopleRows(s: PeopleState, day: number): PeopleRow[] {
  return CAST.filter((d) => knownByName(s, d.id) && arrived(s, d.id, day)).map((d) => {
    const trust = s.trust[d.id];
    const sp = SPECIALS[d.id];
    return {
      id: d.id,
      name: d.name,
      duty: d.dutyLabel,
      trust: trIn('trust', TRUST_WORDS[trustLevel(trust)]),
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

/** What `who`'s Husk held, as a card shows it: their own words, in quotation marks. */
export const heldLine = (who: HuskOwner): string => `“${HUSK_HOLDS[who]}”`;

/** Your own card: a disc and a name as any other's, and what your own Husk held. */
function ownCard(doc: Document): HTMLElement {
  const card = div(doc, 'journal-person journal-person-you');
  const disc = card.appendChild(div(doc, 'journal-person-initial', personInitial('You')));
  disc.setAttribute('aria-hidden', 'true');
  card.appendChild(div(doc, 'journal-person-head')).append(div(doc, 'journal-person-name', 'You'));
  card.append(div(doc, 'journal-person-special journal-person-held', heldLine('you')));
  return card;
}

/**
 * The tab's contents: a card per row, led by the person's initial on a disc, or a line saying nobody is met yet.
 * `freed` is whose Husks have been shot at the exit in any game (the endings book's): each of their cards ends with
 * what theirs held, and yours, once it is among them, has a card of its own after everyone's.
 */
export function peopleCards(doc: Document, rows: readonly PeopleRow[], freed: readonly HuskOwner[] = [], report?: FieldReport): HTMLElement[] {
  const own = freed.includes('you') ? [ownCard(doc)] : [];
  if (rows.length === 0) return [div(doc, 'journal-empty', 'Nobody yet. Walk up to someone and talk to them.'), ...own];
  const cards = rows.map((r) => {
    const card = div(doc, 'journal-person');
    const name = scrub(r.name); // beta stage 10: a deleted name is blank squares
    const disc = card.appendChild(div(doc, 'journal-person-initial', personInitial(name)));
    disc.setAttribute('aria-hidden', 'true'); // the name beside it says it
    const head = card.appendChild(div(doc, 'journal-person-head'));
    head.append(div(doc, 'journal-person-name', name), div(doc, 'journal-person-duty', r.duty));
    const trust = card.appendChild(div(doc, 'journal-person-trust'));
    const bar = trust.appendChild(div(doc, 'journal-person-bar'));
    bar.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < BAR_SEGMENTS; i++) bar.append(div(doc, i < r.bar ? 'journal-person-seg on' : 'journal-person-seg'));
    const info = report?.contacts[r.id];
    trust.append(div(doc, 'journal-person-word', r.trust));
    if (info) {
      trust.append(div(doc, 'field-number', info.trust + '/100'));
      card.append(contactNotes(doc, info));
    }
    if (r.special) card.append(div(doc, 'journal-person-special', scrub(tr(r.special))));
    if (r.remembered) card.append(div(doc, 'journal-person-special journal-person-memory', r.remembered));
    if (freed.includes(r.id)) card.append(div(doc, 'journal-person-special journal-person-held', heldLine(r.id)));
    return card;
  });
  return [...cards, ...own];
}
