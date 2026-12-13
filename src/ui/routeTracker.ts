import { tr } from '../core/i18n';
import { replay, type ReplayProfile } from '../game/replay';
import { reachedCount, type EndingsBook } from '../story/book';
import { ENDING_GROUPS, ENDING_IDS, GROUP_LABELS, bookCount, endingDef, type EndingId } from '../story/endings';
import type { RouteStatus } from '../story/routeProgress';
import { ROUTES, TRACKER as T } from '../story/script/routes';
import { BOOK_UI } from '../story/script/s18book';
import { esc } from './bookPages';
import { scrub } from './scrub';

const text = (key: string): string => esc(scrub(tr(key)));

/** A single clue chosen by this player. Does not displace the ordinary mission pin. */
export function pinnedClue(profile: ReplayProfile = replay): string | null {
  const id = profile.pin;
  return id ? scrub(tr(ROUTES[id][profile.level(id)])) : null;
}

const control = (action: string, title: string, pressed?: boolean): string =>
  `<button type="button" data-route-action="${action}"${pressed === undefined ? '' : ` aria-pressed="${pressed}"`}>${text(title)}</button>`;

export function trackerBar(routes: boolean): string {
  return `<div class="route-bar">${control('list', T.routes, routes)}${control('map', BOOK_UI.map, !routes)}</div>`;
}

export function trackerHtml(
  book: EndingsBook, selected: EndingId, touch: boolean, live?: RouteStatus, profile = replay,
): string {
  const heading = `<div class="book-head"><span class="book-title">${text(T.routes)}</span>` +
    (live ? `<span>${text('Day {n}').replace('{n}', String(live.day))}</span>` : '') +
    `<span class="book-found">${text(bookCount(reachedCount(book)))}</span></div>`;
  const keys = touch ? '' : `<div class="route-keys">${text(T.keys)}</div>`;
  const groups = ENDING_GROUPS.map((group) => {
    const ids = ENDING_IDS.filter((id) => endingDef(id).group === group);
    const total = `${ids.filter((id) => book[id]).length}/${ids.length}`;
    const rows = ids.map((id) => {
      const picked = selected === id, pinned = profile.pin === id;
      const known = !!book[id], clues = ROUTES[id], level = profile.level(id);
      const label = text(known ? endingDef(id).name : clues[0]);
      const blocked = live?.blocked[id];
      const state = blocked ? T.again : live?.later.includes(id) ? T.later : T.open;
      const detail = live ? `<small>${text(state)}</small>` : '';
      const title = `<button type="button" class="route-select" data-route="${id}" aria-expanded="${picked}">` +
        `<b>${known ? '✓' : '?'}</b><span>${label}</span>${pinned ? `<em>${text('Pinned')}</em>` : ''}${detail}</button>`;
      if (!picked) return `<div class="route-row">${title}</div>`;
      const progress = level >= 2 ? live?.counts[id] : null;
      const hints = clues.slice(1, level + 1).map((hint, i) => `<p><b>${i + 1}</b> ${text(hint)}</p>`).join('');
      const reason = blocked && blocked !== T.again && level >= 1 ? `<p class="route-blocked">${text(blocked)}</p>` : '';
      const more = level < 2 ? `${text(T.hint)} ${level + 1}/3` : text(T.spoiler);
      return `<div class="route-row selected">${title}<div class="route-detail"><div aria-live="polite">${hints}${reason}</div>` +
        `<div class="route-controls">` +
        (level < 3 ? `<button type="button" data-route-action="more">${more}</button>` : '') +
        (level ? control('hide', T.hide) : '') + control('pin', pinned ? T.unpin : T.pin, pinned) +
        (known ? control('page', T.collected) : '') + (progress ? `<strong>${progress}</strong>` : '') +
        '</div></div></div>';
    });
    return `<section class="route-group book-g-${group}"><h4 class="book-kicker">${text(GROUP_LABELS[group])} · ${total}</h4>${rows.join('')}</section>`;
  });
  return `<div class="route-tracker">${heading}${keys}${groups.join('')}</div>`;
}
