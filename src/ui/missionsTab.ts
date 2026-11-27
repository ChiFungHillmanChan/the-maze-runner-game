import type { MissionRow } from '../story/missions';

// The journal's Missions tab and the Pages tab's Overheard list, as HTML text: pure, so a test can read them. The
// journal sets them as a pane's innerHTML, so every string that came from game data is escaped here.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const NOTHING_TO_DO = 'Nothing to do yet. Talk to people, and see what the day brings.';

/** The Missions tab: the open missions first, each with its objective, then the done ones struck through. */
export function missionsHtml(rows: readonly MissionRow[]): string {
  if (rows.length === 0) return `<div class="journal-empty">${NOTHING_TO_DO}</div>`;
  const open = rows.filter((r) => !r.done).map(
    (r) => `<div class="journal-mission open"><div class="journal-mission-title">${esc(r.title)}</div>` +
      `<div class="journal-mission-objective">${esc(r.objective)}</div></div>`,
  );
  const done = rows.filter((r) => r.done).map((r) => `<div class="journal-mission done"><s>${esc(r.title)}</s></div>`);
  return [...open, ...done].join('');
}

/** The Pages tab's Overheard list, in the order heard; empty text while nothing has been heard. */
export function overheardHtml(lines: readonly string[]): string {
  if (lines.length === 0) return '';
  return `<div class="journal-overheard-title">Overheard</div>${lines.map((l) => `<div class="journal-overheard-line">${esc(l)}</div>`).join('')}`;
}
