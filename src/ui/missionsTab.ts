import { starsText, type MissionCard, type MissionsTabView } from '../story/missionBoard';

// The journal's Missions tab and the Pages tab's Overheard list, as HTML text: pure, so a test can read them. The
// journal sets them as a pane's innerHTML, so every string that came from game data is escaped here.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const NOTHING_TO_DO = 'Nothing to do yet. Talk to people, and see what the day brings.';

/** One card: its stars and title, what to do, where and when, who gives it and the reward, and its pin. */
function cardHtml(c: MissionCard, pinned: string | null): string {
  const warning = c.kind === 'warning';
  const stars = c.stars > 0 ? `<span class="journal-mission-stars">${starsText(c.stars)}</span> ` : '';
  const place = [c.where, c.when].filter((s): s is string => !!s).map(esc).join(' · ');
  const from = [c.who, c.reward === null ? null : `Reward: ${c.reward}`].filter((s): s is string => !!s).map(esc).join(' · ');
  // A warning is a state, never pinned (missionBoard Decision 6); the pinned card says so in place of its button.
  const pin = warning ? ''
    : c.id === pinned ? '<span class="journal-pinned">Pinned</span>'
    : `<button type="button" class="journal-pin" data-pin="${esc(c.id)}">Pin</button>`;
  return `<div class="journal-mission open${warning ? ' warning' : ''}${c.id === pinned ? ' pinned' : ''}">` +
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
 * until each is done.
 */
export function missionsHtml(v: MissionsTabView): string {
  const open = [...v.cards, ...v.more];
  const out = open.length === 0 ? [`<div class="journal-empty">${NOTHING_TO_DO}</div>`] : open.map((c) => cardHtml(c, v.pinned));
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
