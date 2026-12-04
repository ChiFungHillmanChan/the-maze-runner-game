import type { LogRow } from '../story/devLines';
import { S18V } from '../story/script/s18v';
import { scrub } from './scrub';

// The journal's Log tab (beta spec §17.1): everything the dev has said this run, as the captions read once typed, by day,
// oldest first (the newest at the foot, where the tab opens). Built as HTML text from story/devLines devHistory.

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The Log tab's HTML for `rows`. */
export function logHtml(rows: readonly LogRow[]): string {
  if (rows.length === 0) return `<p class="log-empty">${esc(S18V['log.empty'])}</p>`;
  const out: string[] = [];
  let day = -1;
  for (const r of rows) {
    if (r.day !== day) {
      if (day >= 0) out.push('</ol>');
      day = r.day;
      out.push(`<h3 class="log-day">${esc(S18V['log.day'].replace('{n}', String(day)))}</h3><ol class="log-rows">`);
    }
    const glyph = r.glyph ? ` log-${r.glyph}` : '';
    out.push(`<li class="log-row${glyph}"><span class="log-time">${esc(r.time)}</span><span class="log-text">${esc(scrub(r.text))}</span></li>`);
  }
  out.push('</ol>');
  return out.join('');
}
