import { tr } from '../core/i18n';
import { starsText, type MissionCard, type MissionsTabView } from '../story/missionBoard';
import { BOARD_LINES } from '../story/script/s18';
import type { TodoCard } from '../story/todos';
import { SCROLL_HINT } from './endingsTab';

// The journal's Missions tab and the Pages tab's Overheard list, as HTML text: pure, so a test can read them. The
// journal sets them as a pane's innerHTML, so every string that came from game data is escaped here.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const NOTHING_TO_DO = 'Nothing to do yet. Talk to people, and see what the day brings.';

/**
 * The tab's keys, over its cards: under pointer lock there is no cursor for a Pin button, so the wheel moves a mark
 * from card to card, ↑ and ↓ do too for a player with no wheel (NF-10), and T pins the marked one (Journal; UI-2).
 * Hidden in touch mode, where the buttons are pressed.
 */
export const MISSIONS_KEYS = 'Wheel or ↑ ↓  next card  ·  T  pin it';

/** The cards the mark can stand on, in the tab's order: every open card that can be pinned, so all but the warnings. */
export function markableIds(v: MissionsTabView): string[] {
  return [...v.cards, ...v.more].filter((c) => c.kind !== 'warning').map((c) => c.id);
}

/** One card: its stars and title, what to do, where and when, who gives it and the reward, and its pin. `current`: it carries the mark. */
function cardHtml(c: MissionCard, pinned: string | null, current: boolean): string {
  const warning = c.kind === 'warning';
  const stars = c.stars > 0 ? `<span class="journal-mission-stars">${starsText(c.stars)}</span> ` : '';
  const place = [c.where, c.when].filter((s): s is string => !!s).map((s) => esc(tr(s))).join(' · ');
  const from = [c.who, c.reward === null ? null : `Reward: ${c.reward}`].filter((s): s is string => !!s).map(esc).join(' · ');
  // A warning is a state, never pinned (missionBoard Decision 6); the pinned card says so in place of its button.
  const pin = warning ? ''
    : c.id === pinned ? '<span class="journal-pinned">Pinned</span>'
    : `<button type="button" class="journal-pin" data-pin="${esc(c.id)}">Pin</button>`;
  return `<div class="journal-mission open${warning ? ' warning' : ''}${c.id === pinned ? ' pinned' : ''}${current && !warning ? ' current' : ''}">` +
    `<div class="journal-mission-title">${stars}${esc(c.title)}</div>` +
    `<div class="journal-mission-objective">${esc(c.what)}</div>` +
    (place ? `<div class="journal-mission-where">${place}</div>` : '') +
    (from ? `<div class="journal-mission-who">${from}</div>` : '') +
    pin + '</div>';
}

/**
 * The Missions tab (missionBoard missionsTab): the board's cards (warnings, the main mission, the requests) and the open
 * missions it leaves off (the other main missions, then the requests past the board's three), each with a Pin button but
 * a warning; then the done missions with their outcomes; then, once one is found, the hidden missions, `???` and a hint
 * until each is done. Over them, a line with the tab's keys (while there is a card to pin) and the endings book's
 * "Scroll for more", which shows only while the pane scrolls (Journal.fitMissions). The card `current` names carries
 * the mark T pins (none for null, or for a card that is not there).
 */
export function missionsHtml(v: MissionsTabView, current: string | null = null, checklist?: TodoCard | null): string {
  const open = [...v.cards, ...v.more];
  const keys = markableIds(v).length > 0 ? `<span class="journal-missions-keys">${esc(MISSIONS_KEYS)}</span>` : '';
  const out = [`<div class="journal-missions-top">${keys}<span class="journal-missions-more">${esc(SCROLL_HINT)}</span></div>`];
  if (checklist) {
    const title = tr(BOARD_LINES.todo).replace('{day}', String(checklist.day));
    out.push(`<div class="journal-mission journal-checklist"><div class="journal-mission-title">${esc(title)}</div>`);
    for (const l of checklist.lines) {
      const count = l.done ? tr('Done') : l.expired ? tr('Too late.') : l.progress ?? '';
      const line = l.done || l.expired ? l.text : l.hint ?? l.text;
      out.push(`<div class="journal-test${l.done ? ' complete' : ''}"><span>${esc(tr(line))}</span><strong>${esc(count)}</strong></div>`);
    }
    out.push('</div>');
  }
  if (open.length === 0 && !checklist) out.push(`<div class="journal-empty">${NOTHING_TO_DO}</div>`);
  else for (const c of open) out.push(cardHtml(c, v.pinned, c.id === current));
  if (v.done.length > 0) {
    out.push('<div class="journal-missions-head">Done</div>');
    for (const d of v.done) out.push(`<div class="journal-mission done"><s>${esc(d.line)}</s></div>`);
  }
  if (v.hidden.length > 0) {
    out.push('<div class="journal-missions-head">Hidden missions</div>');
    for (const h of v.hidden) {
      out.push(`<div class="journal-mission journal-secret${h.done ? ' found' : ''}"><div class="journal-mission-title">${esc(h.title)}</div>` +
        `<div class="journal-mission-objective">${esc(h.text)}</div></div>`);
    }
  }
  return out.join('');
}

/** The Pages tab's Overheard list, in the order heard; empty text while nothing has been heard. */
export function overheardHtml(lines: readonly string[]): string {
  if (lines.length === 0) return '';
  return `<div class="journal-overheard-title">Overheard</div>${lines.map((l) => `<div class="journal-overheard-line">${esc(l)}</div>`).join('')}`;
}
