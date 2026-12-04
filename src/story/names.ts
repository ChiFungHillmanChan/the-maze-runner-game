import { tr } from '../core/i18n';
import { CONFIG } from '../config';
import { rngFor } from '../core/rng';

/** What a name may be: a letter, then letters, apostrophes, hyphens and spaces, up to CONFIG.NAME.max in all. */
export const NAME_PATTERN = new RegExp(`^[A-Za-z][A-Za-z' -]{0,${CONFIG.NAME.max - 1}}$`);

/** The name as typed, tidied: trimmed, runs of spaces made one, and a curly apostrophe made a straight one. Not yet checked. */
export function tidyName(raw: string): string {
  return raw.trim().replace(/ +/g, ' ').replace(/[\u2018\u2019\u02BC]/g, "'");
}

/** The name as written, tidied, or null if it is not a name. */
export function cleanName(raw: string): string | null {
  const name = tidyName(raw);
  return name.length >= CONFIG.NAME.min && name.length <= CONFIG.NAME.max && NAME_PATTERN.test(name) ? name : null;
}

/** Text in the language on now, with `{name}` filled in: "newcomer" until there is a name. */
export function withName(text: string, name: string | null): string {
  return tr(text).replaceAll('{name}', name ?? tr('newcomer'));
}

/** The names the entry suggests: original, and none a cast name or one the film and book refusals (tests/ip-names) catch. */
export const NAME_SUGGESTIONS: readonly string[] = Object.freeze([
  'Ash', 'Robin', 'Sam', 'Jo', 'Alex', 'Morgan', 'Rae', 'Kai', 'Noor', 'Eli', 'Bo', 'Cal',
  'Dev', 'Hal', 'Iris', 'Jem', 'Lark', 'Milo', 'Nell', 'Pip', 'Quinn', 'Remy', 'Sasha', 'Teo',
]);

/** The name the entry starts with for this run's seed: always the same one for a seed. */
export function suggestName(seed: number): string {
  return rngFor(seed, 'name').pick(NAME_SUGGESTIONS);
}
